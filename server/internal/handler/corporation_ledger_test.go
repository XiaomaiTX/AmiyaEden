package handler

import (
	"errors"
	"testing"

	"amiya-eden/global"
	"amiya-eden/internal/service"

	"go.uber.org/zap"
	"go.uber.org/zap/zaptest/observer"
	"gorm.io/gorm"
)

func TestLedgerFailureLogsOnlyUnexpectedCauses(t *testing.T) {
	core, logs := observer.New(zap.ErrorLevel)
	previous := global.CurrentLogger()
	global.SetLogger(zap.New(core))
	t.Cleanup(func() { global.SetLogger(previous) })

	ledgerFailure(service.ErrLedgerOverpayment)
	ledgerFailure(gorm.ErrRecordNotFound)
	cause := errors.New("ledger totals overflow")
	if got := ledgerFailure(cause); got.Msg != "corporationLedger.errors.failed" {
		t.Fatalf("unexpected client message: %q", got.Msg)
	}
	entries := logs.All()
	if len(entries) != 1 || entries[0].ContextMap()["error"] != cause.Error() {
		t.Fatalf("expected only the internal error in the log: %v", entries)
	}
}
