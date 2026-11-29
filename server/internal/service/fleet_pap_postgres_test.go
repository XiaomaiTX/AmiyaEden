package service

import (
	"amiya-eden/config"
	"amiya-eden/global"
	"amiya-eden/internal/model"
	"amiya-eden/internal/repository"
	"amiya-eden/internal/testutil"
	"slices"
	"testing"
	"time"

	"go.uber.org/zap"
	"gorm.io/gorm"
)

func newPapSettlementPostgres(t *testing.T) (*gorm.DB, *FleetService) {
	t.Helper()
	db := testutil.Postgres(t)
	if err := db.AutoMigrate(&model.User{}, &model.EveCharacter{}, &model.SystemConfig{},
		&model.Fleet{}, &model.FleetMember{}, &model.FleetPapLog{}, &model.PAPTypeRate{},
		&model.SystemWallet{}, &model.WalletTransaction{}, &model.AuditEvent{}); err != nil {
		t.Fatal(err)
	}
	previousDB, previousRedis, previousConfig := global.DB, global.Redis, global.Config
	previousLogger, previousScheduler := global.CurrentLogger(), FleetAutoSRPFunc
	clearCorpPolicyCache()
	global.DB, global.Redis, global.Config = db, nil, &config.Config{}
	config.ApplyDefaults(global.Config)
	global.SetLogger(zap.NewNop())
	FleetAutoSRPFunc = nil
	t.Cleanup(func() {
		global.DB, global.Redis, global.Config = previousDB, previousRedis, previousConfig
		global.SetLogger(previousLogger)
		FleetAutoSRPFunc = previousScheduler
		clearCorpPolicyCache()
	})
	for _, uid := range []uint{1, 2, 3} {
		seedWalletCapabilityEnabledUserForTests(t, db, uid, int64(1000+uid), 1001)
	}
	setWalletCapabilityPolicyForTests(t, db, 1001, true)
	if err := db.Create(&model.PAPTypeRate{PapType: "cta", DisplayName: "CTA", Rate: 20}).Error; err != nil {
		t.Fatal(err)
	}
	return db, NewFleetService()
}

func seedPapSettlementFleet(t *testing.T, db *gorm.DB, fleetID, srpMode string, users ...uint) {
	t.Helper()
	now := time.Now()
	fleet := model.Fleet{ID: fleetID, Title: "PAP settlement fixture", Importance: "cta", PapCount: 1.5,
		FCUserID: 1, FCCharacterID: 1001, AutoSrpMode: srpMode, StartAt: now.Add(-2 * time.Hour), EndAt: now.Add(-time.Hour)}
	if err := db.Create(&fleet).Error; err != nil {
		t.Fatal(err)
	}
	for _, user := range users {
		seedPapSettlementMember(t, db, fleetID, user)
	}
}

func seedPapSettlementMember(t *testing.T, db *gorm.DB, fleetID string, user uint) {
	t.Helper()
	if err := db.Create(&model.FleetMember{FleetID: fleetID, UserID: user, CharacterID: int64(1000 + user)}).Error; err != nil {
		t.Fatal(err)
	}
}

func TestIssuePapSettlesWalletDifferenceAndReplacesSRPSchedulePostgres(t *testing.T) {
	db, svc := newPapSettlementPostgres(t)
	const fleetID = "pap-cta"
	seedPapSettlementFleet(t, db, fleetID, "auto_approve", 2)

	var scheduleCalls int
	var scheduledBasis time.Time
	FleetAutoSRPFunc = func(id string, issuedAt time.Time) {
		scheduleCalls++
		if id != fleetID {
			t.Errorf("scheduled fleet %q, want %q", id, fleetID)
		}
		scheduledBasis = issuedAt
	}
	type ledgerEntry struct {
		user   uint
		amount float64
	}
	for _, tc := range []struct {
		name     string
		member   uint
		replace  bool
		ledger   []ledgerEntry
		balances map[uint]float64
	}{
		{"initial issue", 2, false, []ledgerEntry{{2, 30}}, map[uint]float64{2: 30}},
		{"unchanged reissue", 2, false, []ledgerEntry{{2, 30}}, map[uint]float64{2: 30}},
		{"replacement member receives difference", 3, true, []ledgerEntry{{2, 30}, {2, -30}, {3, 30}}, map[uint]float64{2: 0, 3: 30}},
	} {
		t.Log(tc.name)
		if tc.replace {
			if err := db.Where("fleet_id = ?", fleetID).Delete(&model.FleetMember{}).Error; err != nil {
				t.Fatal(err)
			}
			seedPapSettlementMember(t, db, fleetID, 3)
		}
		// Start each invocation with a clearly stale schedule, without sleeping.
		if err := db.Model(&model.Fleet{}).Where("id = ?", fleetID).
			Update("auto_srp_scheduled_for", time.Now().Add(-time.Hour)).Error; err != nil {
			t.Fatal(err)
		}
		previousCalls := scheduleCalls
		if err := svc.IssuePap(fleetID, 1, []string{model.RoleFC}); err != nil {
			t.Fatal(err)
		}
		var logs []model.FleetPapLog
		if err := db.Where("fleet_id = ?", fleetID).Find(&logs).Error; err != nil {
			t.Fatal(err)
		}
		if len(logs) != 1 || logs[0].UserID != tc.member || logs[0].PapCount != 1.5 || logs[0].IssuedBy != 1 {
			t.Fatalf("unexpected persisted PAP logs: %+v", logs)
		}
		var fleet model.Fleet
		if err := db.First(&fleet, "id = ?", fleetID).Error; err != nil {
			t.Fatal(err)
		}
		wantSchedule := logs[0].IssuedAt.Add(2 * time.Hour)
		if fleet.AutoSrpScheduledFor == nil || fleet.AutoSrpScheduledFor.Sub(wantSchedule).Abs() > time.Microsecond {
			t.Errorf("schedule = %v, want two hours after issue (%s)", fleet.AutoSrpScheduledFor, wantSchedule)
		}
		if scheduleCalls != previousCalls+1 || scheduledBasis.Sub(logs[0].IssuedAt).Abs() > time.Microsecond {
			t.Errorf("schedule hook: calls=%d issued=%s, want %d and %s", scheduleCalls, scheduledBasis, previousCalls+1, logs[0].IssuedAt)
		}
		var transactions []model.WalletTransaction
		if err := db.Where("ref_id = ?", fleetID).Order("user_id, id").Find(&transactions).Error; err != nil {
			t.Fatal(err)
		}
		if len(transactions) != len(tc.ledger) {
			t.Fatalf("wallet ledger = %+v, want %+v", transactions, tc.ledger)
		}
		for i, row := range transactions {
			if row.UserID != tc.ledger[i].user || row.Amount != tc.ledger[i].amount || row.RefType != "pap_reward" {
				t.Errorf("wallet ledger entry %d = %+v, want %+v / pap_reward", i, row, tc.ledger[i])
			}
		}
		for uid, want := range tc.balances {
			var wallet model.SystemWallet
			if err := db.First(&wallet, "user_id = ?", uid).Error; err != nil || wallet.Balance != want {
				t.Errorf("wallet for user %d = %v (%v), want %v", uid, wallet.Balance, err, want)
			}
		}
	}
}

func TestIssuePapDoesNotPayNewFCSalaryPastMonthlyLimitPostgres(t *testing.T) {
	db, svc := newPapSettlementPostgres(t)
	cfg := repository.NewSysConfigRepository()
	if err := cfg.Set("pap.fc_salary", "125", "test"); err != nil {
		t.Fatal(err)
	}
	if err := cfg.Set("pap.fc_salary_limit", "1", "test"); err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"first-pap", "second-pap"} {
		seedPapSettlementFleet(t, db, id, "disabled", 1)
	}
	for _, id := range []string{"first-pap", "second-pap", "first-pap"} {
		if err := svc.IssuePap(id, 1, []string{model.RoleFC}); err != nil {
			t.Fatalf("issue %s: %v", id, err)
		}
	}
	var salaries []model.WalletTransaction
	if err := db.Where("ref_type = ?", "pap_fc_salary").Find(&salaries).Error; err != nil {
		t.Fatal(err)
	}
	if len(salaries) != 1 || salaries[0].RefID != "first-pap" || salaries[0].UserID != 1 || salaries[0].Amount != 125 {
		t.Fatalf("FC salary ledger = %+v, want one payment of 125 for first-pap", salaries)
	}
	var paidFleets []string
	if err := db.Model(&model.FleetPapLog{}).Order("fleet_id").Pluck("fleet_id", &paidFleets).Error; err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(paidFleets, []string{"first-pap", "second-pap"}) {
		t.Fatalf("PAP records = %v, want one for each fleet despite FC salary cap", paidFleets)
	}
}
