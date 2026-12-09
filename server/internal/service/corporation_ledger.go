package service

import (
	"amiya-eden/internal/model"
	"amiya-eden/internal/repository"
	"errors"
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"

	"gorm.io/gorm"
)

// Stable business error keys are localized by both clients.
var (
	ErrLedgerInput       = errors.New("corporationLedger.errors.invalid")
	ErrLedgerOverpayment = errors.New("corporationLedger.errors.overpayment")
	ErrLedgerReversed    = errors.New("corporationLedger.errors.reversed")
	ErrLedgerRepayments  = errors.New("corporationLedger.errors.activeRepayments")
	ErrLedgerConflict    = errors.New("corporationLedger.errors.conflict")
)

type CorporationLedgerService struct {
	repo  *repository.CorporationLedgerRepository
	audit *AuditService
	users *repository.UserRepository
}

func NewCorporationLedgerService() *CorporationLedgerService {
	return &CorporationLedgerService{repo: repository.NewCorporationLedgerRepository(), audit: NewAuditService(), users: repository.NewUserRepository()}
}

type CorporationLedgerInput struct {
	Amount       float64
	Reason       string
	BusinessDate string
	RequestID    string
}

func ledgerEntry(input CorporationLedgerInput, actor uint) (model.CorporationLedgerEntry, error) {
	// Parse the decimal representation instead of accepting floating-point epsilon
	// around a sub-cent input, especially near the per-entry limit.
	parts := strings.Split(strconv.FormatFloat(input.Amount, 'f', -1, 64), ".")
	fraction := "00"
	if len(parts) == 2 {
		if len(parts[1]) > 2 {
			return model.CorporationLedgerEntry{}, ErrLedgerInput
		}
		fraction = (parts[1] + "00")[:2]
	}
	cents, amountErr := strconv.ParseInt(parts[0]+fraction, 10, 64)
	date, err := time.Parse("2006-01-02", input.BusinessDate)
	reason := strings.TrimSpace(input.Reason)
	requestID := strings.TrimSpace(input.RequestID)
	if actor == 0 || err != nil || date.Format("2006-01-02") != input.BusinessDate ||
		math.IsNaN(input.Amount) || math.IsInf(input.Amount, 0) || input.Amount <= 0 || input.Amount > 1e12 ||
		amountErr != nil ||
		cents < 1 || reason == "" || len([]rune(reason)) > 500 || requestID == "" || len(requestID) > 64 {
		return model.CorporationLedgerEntry{}, ErrLedgerInput
	}
	return model.CorporationLedgerEntry{AmountCents: cents, Reason: reason, BusinessDate: input.BusinessDate, RequestID: requestID, OperatorID: actor}, nil
}
func sameLedgerEntry(a, b model.CorporationLedgerEntry) bool {
	return a.AmountCents == b.AmountCents && a.Reason == b.Reason && a.BusinessDate == b.BusinessDate && a.OperatorID == b.OperatorID
}
func (s *CorporationLedgerService) auditTx(tx *gorm.DB, actor, user, id, debtID uint, action string, entry model.CorporationLedgerEntry) error {
	return s.audit.RecordRequiredEventTx(tx, AuditRecordInput{Category: "corporation_ledger", Action: action, ActorUserID: actor, TargetUserID: user,
		ResourceType: "corporation_ledger", ResourceID: fmt.Sprint(id), Result: model.AuditResultSuccess,
		Details: map[string]interface{}{"debt_id": debtID, "amount_cents": entry.AmountCents, "reason": entry.Reason, "business_date": entry.BusinessDate, "request_id": entry.RequestID, "reversal_reason": entry.ReversalReason}})
}
func (s *CorporationLedgerService) CreateDebt(actor, user uint, input CorporationLedgerInput) error {
	entry, err := ledgerEntry(input, actor)
	if err != nil || user == 0 {
		return ErrLedgerInput
	}
	return s.repo.Transaction(func(tx *gorm.DB, r *repository.CorporationLedgerRepository) error {
		if _, err := s.users.GetByIDTx(tx, user); err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrLedgerInput
			}
			return err
		}
		row := model.CorporationDebt{CorporationLedgerEntry: entry, UserID: user}
		created, err := r.CreateDebt(&row)
		if err != nil {
			return err
		}
		if !created {
			existing, err := r.DebtByRequest(entry.RequestID)
			if err != nil {
				return err
			}
			if existing.UserID != user || !sameLedgerEntry(existing.CorporationLedgerEntry, entry) {
				return ErrLedgerConflict
			}
			return nil
		}
		return s.auditTx(tx, actor, user, row.ID, row.ID, "create_debt", entry)
	})
}
func (s *CorporationLedgerService) Repay(actor, debtID uint, input CorporationLedgerInput) error {
	entry, err := ledgerEntry(input, actor)
	if err != nil {
		return err
	}
	return s.repo.Transaction(func(tx *gorm.DB, r *repository.CorporationLedgerRepository) error {
		debt, err := r.LockDebt(debtID)
		if err != nil {
			return err
		}
		existing, err := r.RepaymentByRequest(entry.RequestID)
		if err == nil {
			if existing.DebtID != debtID || !sameLedgerEntry(existing.CorporationLedgerEntry, entry) {
				return ErrLedgerConflict
			}
			return nil
		}
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		if debt.ReversedAt != nil {
			return ErrLedgerReversed
		}
		paid, err := r.RepaymentTotal(debtID)
		if err != nil {
			return err
		}
		if entry.AmountCents > debt.AmountCents-paid {
			return ErrLedgerOverpayment
		}
		row := model.CorporationRepayment{CorporationLedgerEntry: entry, DebtID: debtID}
		created, err := r.CreateRepayment(&row)
		if err != nil {
			return err
		}
		if !created {
			return ErrLedgerConflict
		}
		return s.auditTx(tx, actor, debt.UserID, row.ID, debt.ID, "create_repayment", entry)
	})
}
func (s *CorporationLedgerService) Reverse(actor, id uint, repayment bool, reason string) error {
	reason = strings.TrimSpace(reason)
	if actor == 0 || id == 0 || reason == "" || len([]rune(reason)) > 500 {
		return ErrLedgerInput
	}
	return s.repo.Transaction(func(tx *gorm.DB, r *repository.CorporationLedgerRepository) error {
		debtID := id
		if repayment {
			row, err := r.GetRepayment(id)
			if err != nil {
				return err
			}
			debtID = row.DebtID
		}
		debt, err := r.LockDebt(debtID)
		if err != nil {
			return err
		}
		entry := debt.CorporationLedgerEntry
		action := "reverse_debt"
		if repayment {
			row, err := r.GetRepayment(id)
			if err != nil {
				return err
			}
			entry = row.CorporationLedgerEntry
			action = "reverse_repayment"
		}
		if entry.ReversedAt != nil {
			if entry.ReversalReason == reason && entry.ReversedBy == actor {
				return nil
			}
			return ErrLedgerReversed
		}
		if !repayment {
			paid, err := r.RepaymentTotal(id)
			if err != nil {
				return err
			}
			if paid > 0 {
				return ErrLedgerRepayments
			}
		}
		at := time.Now()
		if repayment {
			err = r.ReverseRepayment(id, actor, reason, at)
		} else {
			err = r.ReverseDebt(id, actor, reason, at)
		}
		if err != nil {
			return err
		}
		entry.ReversalReason = reason
		return s.auditTx(tx, actor, debt.UserID, id, debt.ID, action, entry)
	})
}
func (s *CorporationLedgerService) ListDebts(user uint, page, size int) ([]model.CorporationDebtRow, int64, error) {
	return s.repo.ListDebts(user, page, size)
}
func (s *CorporationLedgerService) Detail(id uint, page, size int) (*model.CorporationDebtRow, []model.CorporationRepayment, int64, error) {
	// Writers lock this parent exclusively, so readers can share it while reading totals and history.
	var debt *model.CorporationDebtRow
	var rows []model.CorporationRepayment
	var count int64
	err := s.repo.Transaction(func(_ *gorm.DB, r *repository.CorporationLedgerRepository) error {
		if err := r.LockDebtForRead(id); err != nil {
			return err
		}
		var err error
		debt, err = r.GetDebt(id)
		if err != nil {
			return err
		}
		rows, count, err = r.ListRepayments(id, page, size)
		return err
	})
	return debt, rows, count, err
}
func (s *CorporationLedgerService) Summary() ([]model.CorporationManagerTotal, int64, int64, error) {
	rows, err := s.repo.Summary()
	if err != nil {
		return nil, 0, 0, err
	}
	var debt, paid int64
	for _, row := range rows {
		if row.DebtCents > math.MaxInt64-debt || row.RepaidCents > math.MaxInt64-paid {
			return nil, 0, 0, errors.New("ledger totals overflow")
		}
		debt += row.DebtCents
		paid += row.RepaidCents
	}
	return rows, debt, paid, nil
}
func (s *CorporationLedgerService) Names(ids []uint) (map[uint]string, error) {
	return s.repo.Names(uniqueNonZeroUserIDs(ids))
}
