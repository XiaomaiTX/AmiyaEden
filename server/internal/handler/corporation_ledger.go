package handler

import (
	"amiya-eden/global"
	"amiya-eden/internal/apicontract"
	"amiya-eden/internal/middleware"
	"amiya-eden/internal/model"
	"amiya-eden/internal/service"
	"amiya-eden/pkg/response"
	"context"
	"errors"
	"math"

	"github.com/gin-gonic/gin"
	"go.uber.org/zap"
	"gorm.io/gorm"
)

type CorporationLedgerHandler struct {
	svc *service.CorporationLedgerService
}

func NewCorporationLedgerHandler() *CorporationLedgerHandler {
	return &CorporationLedgerHandler{svc: service.NewCorporationLedgerService()}
}
func ledgerActor(ctx context.Context) uint {
	if c, ok := ctx.(*gin.Context); ok {
		return middleware.GetUserID(c)
	}
	return 0
}
func ledgerFailure(err error) apicontract.BusinessError {
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return contractBusinessError(response.CodeBizError, "corporationLedger.errors.notFound")
	}
	for _, known := range []error{service.ErrLedgerInput, service.ErrLedgerOverpayment, service.ErrLedgerReversed, service.ErrLedgerRepayments, service.ErrLedgerConflict} {
		if errors.Is(err, known) {
			return contractBusinessError(response.CodeBizError, known.Error())
		}
	}
	if logger := global.CurrentLogger(); logger != nil {
		logger.Error("Corporation ledger operation failed", zap.Error(err))
	}
	return contractBusinessError(response.CodeBizError, "corporationLedger.errors.failed")
}
func ledgerPagination(page, size *int) (int, int) {
	p, s := 1, 200
	if page != nil && *page > 0 && *page <= 1000000 {
		p = *page
	}
	if size != nil && *size > 0 {
		s = min(*size, 1000)
	}
	return p, s
}
func ledgerInput(body apicontract.CorporationLedgerEntryInput) service.CorporationLedgerInput {
	return service.CorporationLedgerInput{Amount: body.Amount, Reason: body.Reason, BusinessDate: body.BusinessDate, RequestID: body.RequestId}
}
func validLedgerID(id int) bool {
	return id > 0 && uint64(id) <= math.MaxUint32
}
func ledgerRecord(row model.CorporationLedgerEntry, names map[uint]string) apicontract.CorporationLedgerRecord {
	return apicontract.CorporationLedgerRecord{Id: int(row.ID), Amount: float64(row.AmountCents) / 100, Reason: row.Reason, BusinessDate: row.BusinessDate,
		OperatorId: int(row.OperatorID), OperatorName: names[row.OperatorID], CreatedAt: row.CreatedAt, ReversedAt: row.ReversedAt,
		ReversedBy: int(row.ReversedBy), ReversedByName: names[row.ReversedBy], ReversalReason: row.ReversalReason}
}
func ledgerDebt(row model.CorporationDebtRow, names map[uint]string) apicontract.CorporationDebt {
	entry := ledgerRecord(row.CorporationLedgerEntry, names)
	outstanding := row.AmountCents - row.RepaidCents
	if row.ReversedAt != nil {
		outstanding = 0
	}
	return apicontract.CorporationDebt{Id: entry.Id, Amount: entry.Amount, Reason: entry.Reason, BusinessDate: entry.BusinessDate,
		OperatorId: entry.OperatorId, OperatorName: entry.OperatorName, CreatedAt: entry.CreatedAt, ReversedAt: entry.ReversedAt,
		ReversedBy: entry.ReversedBy, ReversedByName: entry.ReversedByName, ReversalReason: entry.ReversalReason,
		UserId: int(row.UserID), ManagerName: names[row.UserID], Repaid: float64(row.RepaidCents) / 100, Outstanding: float64(outstanding) / 100}
}
func (h *CorporationLedgerHandler) GetCorporationLedgerSummary(_ context.Context, _ apicontract.GetCorporationLedgerSummaryRequestObject) (apicontract.GetCorporationLedgerSummaryResponseObject, error) {
	var out apicontract.GetCorporationLedgerSummary200JSONResponse
	rows, debt, paid, err := h.svc.Summary()
	if err != nil {
		return &out, out.FromBusinessError(ledgerFailure(err))
	}
	ids := make([]uint, 0, len(rows))
	for _, row := range rows {
		ids = append(ids, row.UserID)
	}
	names, err := h.svc.Names(ids)
	if err != nil {
		return &out, out.FromBusinessError(ledgerFailure(err))
	}
	data := apicontract.CorporationLedgerSummary{Totals: apicontract.CorporationLedgerTotals{Debt: float64(debt) / 100, Repaid: float64(paid) / 100, Outstanding: float64(debt-paid) / 100}, Managers: make([]apicontract.CorporationLedgerManager, 0, len(rows))}
	for _, row := range rows {
		data.Managers = append(data.Managers, apicontract.CorporationLedgerManager{UserId: int(row.UserID), ManagerName: names[row.UserID], Debt: float64(row.DebtCents) / 100, Repaid: float64(row.RepaidCents) / 100, Outstanding: float64(row.DebtCents-row.RepaidCents) / 100})
	}
	return &out, out.FromCorporationLedgerSummarySuccess(apicontract.CorporationLedgerSummarySuccess{Code: 200, Msg: "success", Data: data})
}
func (h *CorporationLedgerHandler) ListCorporationDebts(_ context.Context, req apicontract.ListCorporationDebtsRequestObject) (apicontract.ListCorporationDebtsResponseObject, error) {
	var out apicontract.ListCorporationDebts200JSONResponse
	page, size := ledgerPagination(req.Params.Page, req.Params.PageSize)
	var user uint
	if req.Params.UserId != nil {
		if !validLedgerID(*req.Params.UserId) {
			return &out, out.FromBusinessError(ledgerFailure(service.ErrLedgerInput))
		}
		user = uint(*req.Params.UserId)
	}
	rows, total, err := h.svc.ListDebts(user, page, size)
	if err != nil {
		return &out, out.FromBusinessError(ledgerFailure(err))
	}
	ids := make([]uint, 0, len(rows)*3)
	for _, row := range rows {
		ids = append(ids, row.UserID, row.OperatorID, row.ReversedBy)
	}
	names, err := h.svc.Names(ids)
	if err != nil {
		return &out, out.FromBusinessError(ledgerFailure(err))
	}
	data := apicontract.CorporationDebtPage{List: make([]apicontract.CorporationDebt, 0, len(rows)), Total: total, Page: page, PageSize: size}
	for _, row := range rows {
		data.List = append(data.List, ledgerDebt(row, names))
	}
	return &out, out.FromCorporationDebtPageSuccess(apicontract.CorporationDebtPageSuccess{Code: 200, Msg: "success", Data: data})
}
func (h *CorporationLedgerHandler) GetCorporationDebt(_ context.Context, req apicontract.GetCorporationDebtRequestObject) (apicontract.GetCorporationDebtResponseObject, error) {
	var out apicontract.GetCorporationDebt200JSONResponse
	if !validLedgerID(req.Id) {
		return &out, out.FromBusinessError(ledgerFailure(service.ErrLedgerInput))
	}
	page, size := ledgerPagination(req.Params.Page, req.Params.PageSize)
	debt, rows, total, err := h.svc.Detail(uint(req.Id), page, size)
	if err != nil {
		return &out, out.FromBusinessError(ledgerFailure(err))
	}
	ids := []uint{debt.UserID, debt.OperatorID, debt.ReversedBy}
	for _, row := range rows {
		ids = append(ids, row.OperatorID, row.ReversedBy)
	}
	names, err := h.svc.Names(ids)
	if err != nil {
		return &out, out.FromBusinessError(ledgerFailure(err))
	}
	data := apicontract.CorporationDebtDetail{Debt: ledgerDebt(*debt, names), List: make([]apicontract.CorporationLedgerRecord, 0, len(rows)), Total: total, Page: page, PageSize: size}
	for _, row := range rows {
		data.List = append(data.List, ledgerRecord(row.CorporationLedgerEntry, names))
	}
	return &out, out.FromCorporationDebtDetailSuccess(apicontract.CorporationDebtDetailSuccess{Code: 200, Msg: "success", Data: data})
}
func (h *CorporationLedgerHandler) CreateCorporationDebt(ctx context.Context, req apicontract.CreateCorporationDebtRequestObject) (apicontract.CreateCorporationDebtResponseObject, error) {
	var out apicontract.CreateCorporationDebt200JSONResponse
	if req.Body == nil || !validLedgerID(req.Body.UserId) {
		return &out, out.FromBusinessError(ledgerFailure(service.ErrLedgerInput))
	}
	b := req.Body
	err := h.svc.CreateDebt(ledgerActor(ctx), uint(b.UserId), service.CorporationLedgerInput{Amount: b.Amount, Reason: b.Reason, BusinessDate: b.BusinessDate, RequestID: b.RequestId})
	if err != nil {
		return &out, out.FromBusinessError(ledgerFailure(err))
	}
	return &out, out.FromNullSuccess(apicontract.NullSuccess{Code: 200, Msg: "success"})
}
func (h *CorporationLedgerHandler) CreateCorporationRepayment(ctx context.Context, req apicontract.CreateCorporationRepaymentRequestObject) (apicontract.CreateCorporationRepaymentResponseObject, error) {
	var out apicontract.CreateCorporationRepayment200JSONResponse
	if req.Body == nil || !validLedgerID(req.Id) {
		return &out, out.FromBusinessError(ledgerFailure(service.ErrLedgerInput))
	}
	if err := h.svc.Repay(ledgerActor(ctx), uint(req.Id), ledgerInput(*req.Body)); err != nil {
		return &out, out.FromBusinessError(ledgerFailure(err))
	}
	return &out, out.FromNullSuccess(apicontract.NullSuccess{Code: 200, Msg: "success"})
}
func (h *CorporationLedgerHandler) ReverseCorporationDebt(ctx context.Context, req apicontract.ReverseCorporationDebtRequestObject) (apicontract.ReverseCorporationDebtResponseObject, error) {
	var out apicontract.ReverseCorporationDebt200JSONResponse
	if req.Body == nil || !validLedgerID(req.Id) {
		return &out, out.FromBusinessError(ledgerFailure(service.ErrLedgerInput))
	}
	if err := h.svc.Reverse(ledgerActor(ctx), uint(req.Id), false, req.Body.Reason); err != nil {
		return &out, out.FromBusinessError(ledgerFailure(err))
	}
	return &out, out.FromNullSuccess(apicontract.NullSuccess{Code: 200, Msg: "success"})
}
func (h *CorporationLedgerHandler) ReverseCorporationRepayment(ctx context.Context, req apicontract.ReverseCorporationRepaymentRequestObject) (apicontract.ReverseCorporationRepaymentResponseObject, error) {
	var out apicontract.ReverseCorporationRepayment200JSONResponse
	if req.Body == nil || !validLedgerID(req.Id) {
		return &out, out.FromBusinessError(ledgerFailure(service.ErrLedgerInput))
	}
	if err := h.svc.Reverse(ledgerActor(ctx), uint(req.Id), true, req.Body.Reason); err != nil {
		return &out, out.FromBusinessError(ledgerFailure(err))
	}
	return &out, out.FromNullSuccess(apicontract.NullSuccess{Code: 200, Msg: "success"})
}
