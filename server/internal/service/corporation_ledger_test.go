package service

import (
	"amiya-eden/global"
	"amiya-eden/internal/model"
	"amiya-eden/internal/testutil"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"testing"
	"time"

	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
)

func ledgerTestService(t *testing.T, db *gorm.DB) *CorporationLedgerService {
	t.Helper()
	if db == nil {
		var err error
		db, err = gorm.Open(sqlite.Open(fmt.Sprintf("file:ledger_%d?mode=memory&cache=shared", time.Now().UnixNano())), &gorm.Config{})
		if err != nil {
			t.Fatal(err)
		}
		conn, err := db.DB()
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = conn.Close() })
	}
	if err := db.AutoMigrate(&model.User{}, &model.EveCharacter{}, &model.CorporationDebt{}, &model.CorporationRepayment{}, &model.AuditEvent{}); err != nil {
		t.Fatal(err)
	}
	previous := global.DB
	global.DB = db
	t.Cleanup(func() { global.DB = previous })
	for _, id := range []uint{1, 2, 3} {
		if err := db.Create(&model.User{BaseModel: model.BaseModel{ID: id}, Nickname: fmt.Sprint("Manager ", id)}).Error; err != nil {
			t.Fatal(err)
		}
	}
	return NewCorporationLedgerService()
}
func ledgerTestInput(amount float64, key string) CorporationLedgerInput {
	return CorporationLedgerInput{Amount: amount, Reason: "Sale proceeds", BusinessDate: "2026-12-07", RequestID: key}
}
func ledgerTestDebt(t *testing.T, s *CorporationLedgerService, user uint, amount float64, key string) uint {
	t.Helper()
	if err := s.CreateDebt(1, user, ledgerTestInput(amount, key)); err != nil {
		t.Fatal(err)
	}
	row, err := s.repo.DebtByRequest(key)
	if err != nil {
		t.Fatal(err)
	}
	return row.ID
}
func TestCorporationLedgerPartialRepaymentTotalsAndReversals(t *testing.T) {
	s := ledgerTestService(t, nil)
	a := ledgerTestDebt(t, s, 2, 1000, "debt-a")
	_ = ledgerTestDebt(t, s, 2, 200, "debt-b")
	b := ledgerTestDebt(t, s, 3, 500, "debt-c")
	for _, p := range []struct {
		id     uint
		amount float64
		key    string
	}{{a, 300, "p1"}, {a, 200, "p2"}, {b, 100, "p3"}} {
		if err := s.Repay(1, p.id, ledgerTestInput(p.amount, p.key)); err != nil {
			t.Fatal(err)
		}
	}
	managers, debt, paid, err := s.Summary()
	if err != nil || len(managers) != 2 || debt != 170000 || paid != 60000 || managers[0].DebtCents != 120000 || managers[0].RepaidCents != 50000 {
		t.Fatalf("summary %+v %d %d: %v", managers, debt, paid, err)
	}
	rows, total, err := s.ListDebts(2, 1, 1)
	if err != nil || total != 2 || len(rows) != 1 {
		t.Fatalf("filtered page: %+v %d %v", rows, total, err)
	}
	_, debt, paid, err = s.Summary()
	if err != nil || debt != 170000 || paid != 60000 {
		t.Fatal("pagination changed totals")
	}
	if err := s.Repay(1, a, ledgerTestInput(500.01, "over")); !errors.Is(err, ErrLedgerOverpayment) {
		t.Fatalf("overpay: %v", err)
	}
	if err := s.Reverse(1, a, false, "Mistake"); !errors.Is(err, ErrLedgerRepayments) {
		t.Fatalf("debt with repayments reversed: %v", err)
	}
	p, err := s.repo.RepaymentByRequest("p1")
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Reverse(1, p.ID, true, "Wrong payment"); err != nil {
		t.Fatal(err)
	}
	if err := s.Reverse(1, p.ID, true, "Wrong payment"); err != nil {
		t.Fatal("reversal retry", err)
	}
	detail, history, count, err := s.Detail(a, 1, 1)
	if err != nil || count != 2 || len(history) != 1 || detail.RepaidCents != 20000 {
		t.Fatalf("detail: %+v %+v %v", detail, history, err)
	}
	p, err = s.repo.RepaymentByRequest("p1")
	if err != nil || p.ReversedAt == nil || p.ReversedBy != 1 || p.ReversalReason != "Wrong payment" || p.Reason != "Sale proceeds" {
		t.Fatalf("lost history %+v %v", p, err)
	}
	p, err = s.repo.RepaymentByRequest("p2")
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Reverse(1, p.ID, true, "Wrong payment"); err != nil {
		t.Fatal(err)
	}
	if err := s.Reverse(1, a, false, "Wrong debtor"); err != nil {
		t.Fatal(err)
	}
	for _, action := range []string{"create_repayment", "reverse_repayment"} {
		var event model.AuditEvent
		if err := global.DB.Where("action = ? AND resource_id = ?", action, fmt.Sprint(p.ID)).First(&event).Error; err != nil {
			t.Fatal(err)
		}
		var details struct {
			DebtID uint `json:"debt_id"`
		}
		if err := json.Unmarshal([]byte(event.DetailsJSON), &details); err != nil || details.DebtID != a {
			t.Fatalf("%s audit for repayment %d missing parent %d: %s", action, p.ID, a, event.DetailsJSON)
		}
	}
	if err := s.Repay(1, a, ledgerTestInput(1, "reversed")); !errors.Is(err, ErrLedgerReversed) {
		t.Fatal(err)
	}
	_, debt, paid, err = s.Summary()
	if err != nil || debt != 70000 || paid != 10000 {
		t.Fatalf("reversed summary %d %d %v", debt, paid, err)
	}
	all, total, err := s.ListDebts(0, 1, 200)
	if err != nil || total != 3 || len(all) != 3 {
		t.Fatal("original debt disappeared")
	}
}
func TestCorporationLedgerValidationAndIdempotency(t *testing.T) {
	s := ledgerTestService(t, nil)
	for _, amount := range []float64{0, -1, 0.001, 1.234, 999999999999.9999, math.NaN(), math.Inf(1), 1e12 + 1} {
		if err := s.CreateDebt(1, 2, ledgerTestInput(amount, fmt.Sprint(amount))); !errors.Is(err, ErrLedgerInput) {
			t.Fatalf("accepted invalid amount %v: %v", amount, err)
		}
	}
	for _, amount := range []float64{0.01, 0.29, 123456789.12, 1e12} {
		if _, err := ledgerEntry(ledgerTestInput(amount, "valid"), 1); err != nil {
			t.Fatalf("rejected valid %v", amount)
		}
	}
	for _, input := range []CorporationLedgerInput{{Amount: 1, Reason: " ", BusinessDate: "2026-12-07", RequestID: "x"}, {Amount: 1, Reason: "x", BusinessDate: "2026-02-30", RequestID: "x"}, {Amount: 1, Reason: "x", BusinessDate: "2026-12-07"}} {
		if err := s.CreateDebt(1, 2, input); !errors.Is(err, ErrLedgerInput) {
			t.Fatal("invalid input accepted", err)
		}
	}
	if err := s.CreateDebt(1, 999, ledgerTestInput(1, "missing")); !errors.Is(err, ErrLedgerInput) {
		t.Fatal(err)
	}
	id := ledgerTestDebt(t, s, 2, 10.01, "same")
	if err := s.CreateDebt(1, 2, ledgerTestInput(10.01, "same")); err != nil {
		t.Fatal(err)
	}
	if err := s.CreateDebt(1, 3, ledgerTestInput(10.01, "same")); !errors.Is(err, ErrLedgerConflict) {
		t.Fatal(err)
	}
	input := ledgerTestInput(10.01, "pay")
	if err := s.Repay(1, id, input); err != nil {
		t.Fatal(err)
	}
	if err := s.Repay(1, id, input); err != nil {
		t.Fatal("fully paid retry", err)
	}
	input.Amount = 1
	if err := s.Repay(1, id, input); !errors.Is(err, ErrLedgerConflict) {
		t.Fatal(err)
	}
	var audits int64
	if err := global.DB.Model(&model.AuditEvent{}).Count(&audits).Error; err != nil || audits != 2 {
		t.Fatalf("duplicate audit %d %v", audits, err)
	}
}
func TestCorporationLedgerAuditFailureRollsBackEveryMutation(t *testing.T) {
	s := ledgerTestService(t, nil)
	id := ledgerTestDebt(t, s, 2, 100, "debt")
	if err := s.Repay(1, id, ledgerTestInput(10, "repayment")); err != nil {
		t.Fatal(err)
	}
	p, err := s.repo.RepaymentByRequest("repayment")
	if err != nil {
		t.Fatal(err)
	}
	if err := global.DB.Migrator().DropTable(&model.AuditEvent{}); err != nil {
		t.Fatal(err)
	}
	for _, mutate := range []func() error{
		func() error { return s.CreateDebt(1, 2, ledgerTestInput(1, "audit-fail")) },
		func() error { return s.Repay(1, id, ledgerTestInput(1, "audit-fail")) },
		func() error { return s.Reverse(1, p.ID, true, "Correction") },
	} {
		if err := mutate(); err == nil {
			t.Fatal("mutation succeeded without audit table")
		}
	}
	if _, err := s.repo.DebtByRequest("audit-fail"); !errors.Is(err, gorm.ErrRecordNotFound) {
		t.Fatal("debt was not rolled back")
	}
	paid, err := s.repo.RepaymentTotal(id)
	if err != nil || paid != 1000 {
		t.Fatal("payment or reversal was not rolled back", paid, err)
	}
	// A separate unpaid debt exercises debt reversal rollback.
	if err := global.DB.AutoMigrate(&model.AuditEvent{}); err != nil {
		t.Fatal(err)
	}
	unpaid := ledgerTestDebt(t, s, 3, 10, "unpaid")
	if err := global.DB.Migrator().DropTable(&model.AuditEvent{}); err != nil {
		t.Fatal(err)
	}
	if err := s.Reverse(1, unpaid, false, "Correction"); err == nil {
		t.Fatal("debt reversal succeeded without audit")
	}
	row, err := s.repo.GetDebt(unpaid)
	if err != nil || row.ReversedAt != nil {
		t.Fatal("debt reversal not rolled back", err)
	}
}
func TestCorporationLedgerConcurrentRepaymentsPostgres(t *testing.T) {
	s := ledgerTestService(t, testutil.Postgres(t))
	id := ledgerTestDebt(t, s, 2, 100, "debt")
	start := make(chan struct{})
	results := make(chan error, 2)
	for _, key := range []string{"a", "b"} {
		go func() { <-start; results <- s.Repay(1, id, ledgerTestInput(60, key)) }()
	}
	close(start)
	success, rejected := 0, 0
	for range 2 {
		err := <-results
		if err == nil {
			success++
		} else if errors.Is(err, ErrLedgerOverpayment) {
			rejected++
		} else {
			t.Fatal(err)
		}
	}
	if success != 1 || rejected != 1 {
		t.Fatalf("success=%d rejected=%d", success, rejected)
	}
	paid, err := s.repo.RepaymentTotal(id)
	if err != nil || paid != 6000 {
		t.Fatal("concurrent overpayment", paid, err)
	}
	detail, history, count, err := s.Detail(id, 1, 200)
	if err != nil || detail.RepaidCents != 6000 || count != 1 || len(history) != 1 {
		t.Fatalf("Postgres detail: %+v %+v %d %v", detail, history, count, err)
	}
	managers, debt, repaid, err := s.Summary()
	if err != nil || debt != 10000 || repaid != 6000 || len(managers) != 1 {
		t.Fatalf("Postgres totals: %+v %d %d %v", managers, debt, repaid, err)
	}
	names, err := s.Names([]uint{1, 2})
	if err != nil || names[2] != "Manager 2" {
		t.Fatalf("Postgres names: %+v %v", names, err)
	}
	if err := s.Reverse(1, history[0].ID, true, "Correction"); err != nil {
		t.Fatal(err)
	}
	if err := s.Reverse(1, id, false, "Correction"); err != nil {
		t.Fatal(err)
	}
	managers, debt, repaid, err = s.Summary()
	if err != nil || debt != 0 || repaid != 0 || len(managers) != 1 {
		t.Fatalf("Postgres reversed totals: %+v %d %d %v", managers, debt, repaid, err)
	}
}

func TestCorporationLedgerConcurrentDetailReadersPostgres(t *testing.T) {
	db := testutil.Postgres(t)
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	s := ledgerTestService(t, db.WithContext(ctx))
	id := ledgerTestDebt(t, s, 2, 100, "shared-read")
	reader := db.Begin()
	if reader.Error != nil {
		t.Fatal(reader.Error)
	}
	defer reader.Rollback()
	if err := reader.Exec("SELECT id FROM corporation_debt WHERE id = ? FOR SHARE", id).Error; err != nil {
		t.Fatal(err)
	}
	if _, _, _, err := s.Detail(id, 1, 10); err != nil {
		t.Fatalf("second reader could not open the same debt: %v", err)
	}
}
