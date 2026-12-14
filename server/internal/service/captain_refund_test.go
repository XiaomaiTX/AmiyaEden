package service

import (
	"amiya-eden/config"
	"amiya-eden/global"
	"amiya-eden/internal/model"
	"amiya-eden/internal/testutil"
	"encoding/json"
	"fmt"
	"testing"
	"time"

	"gorm.io/gorm"
)

func TestUnifiedNewbroBoundariesAndMissingData(t *testing.T) {
	now := time.Date(2026, 11, 10, 12, 0, 0, 0, time.UTC)
	birthday := now.AddDate(0, 0, -90)
	older := birthday.Add(-time.Nanosecond)
	for _, tc := range []struct {
		name   string
		chars  []NewbroCharacterSnapshot
		want   bool
		reason string
	}{
		{"inclusive limits", []NewbroCharacterSnapshot{{1, 4_000_000, true, &birthday}, {2, 6_000_000, true, &birthday}}, true, ""},
		{"sum exceeds", []NewbroCharacterSnapshot{{1, 6_000_000, true, &birthday}, {2, 6_000_000, true, &birthday}}, false, "skill_points_too_high"},
		{"oldest character", []NewbroCharacterSnapshot{{1, 1, true, &birthday}, {2, 1, true, &older}}, false, "character_too_old"},
		{"missing birthday", []NewbroCharacterSnapshot{{1, 1, true, nil}}, false, "missing_character_data"},
		{"missing skills", []NewbroCharacterSnapshot{{1, 0, false, &birthday}}, false, "missing_character_data"},
		{"known zero skills", []NewbroCharacterSnapshot{{1, 0, true, &birthday}}, true, ""},
		{"no characters", nil, false, "no_characters"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			r := EvaluateUnifiedNewbro(tc.chars, 10_000_000, 90, now)
			if r.IsCurrentlyNewbro != tc.want || r.DisqualifiedReason != tc.reason {
				t.Fatalf("unexpected result: %+v", r)
			}
		})
	}
}
func TestRefundMatchingAndTimeBoundaries(t *testing.T) {
	start := time.Date(2026, 11, 10, 10, 0, 0, 0, time.UTC)
	end := start.Add(time.Hour)
	calc := CaptainRefundCalculation{Request: CaptainRefundRequest{CaptainCharacterID: 1, SystemID: 30000001, Start: start, End: end}, Settings: CaptainRefundSettings{TaxRate: 30}, ISKPerFuxiCoin: 1_000_000, Members: []RefundMember{{CharacterID: 1, UserID: 1}, {CharacterID: 2, UserID: 2, Eligibility: NewbroEligibilityResult{IsCurrentlyNewbro: true}}, {CharacterID: 3, UserID: 3}}}
	journal := func(id, char int64, at time.Time, amount float64) model.EVECharacterWalletJournal {
		return model.EVECharacterWalletJournal{ID: id, CharacterID: char, Date: at, Amount: amount, RefType: "bounty_prizes", ContextID: 30000001}
	}
	rows := []model.EVECharacterWalletJournal{journal(1, 1, start, 1_000_000), journal(2, 2, start.Add(5*time.Minute), 2_000_000), journal(3, 3, start.Add(4*time.Minute), 3_000_000), journal(4, 2, start.Add(5*time.Minute+time.Nanosecond), 10_000_000), journal(5, 2, end, 10_000_000)}
	rows = append(rows, rows[1]) // Duplicate input must never double count.
	calculateRefundJournals(&calc, rows)
	if !calc.HasNewbro || calc.Bounty != 6_000_000 || calc.Reward != 1.8 || len(calc.Journals) != 3 {
		t.Fatalf("unexpected calculation: %+v", calc)
	}
	for _, j := range calc.Journals {
		if j.CharacterID != 1 && j.MatchJournalID != 1 {
			t.Fatal("missing match evidence")
		}
	}
	calc.Members[1].UserID = 1
	calc.HasNewbro = false
	calc.Journals = nil
	calc.Bounty = 0
	calculateRefundJournals(&calc, rows)
	if calc.HasNewbro {
		t.Fatal("applicant alt cannot supply newbro slot")
	}
}
func refundTestDB(t *testing.T) (*gorm.DB, *CaptainRefundService, CaptainRefundRequest) {
	t.Helper()
	db := newServiceTestDB(t, "captain_refund")
	svc, req := seedRefundTestDB(t, db)
	return db, svc, req
}

func seedRefundTestDB(t *testing.T, db *gorm.DB) (*CaptainRefundService, CaptainRefundRequest) {
	t.Helper()
	if err := db.AutoMigrate(&model.User{}, &model.UserRole{}, &model.EveCharacter{}, &model.EveCharacterSkill{}, &model.EVECharacterWallet{}, &model.EVECharacterWalletJournal{}, &model.SystemConfig{}, &model.CaptainRefund{}, &model.CaptainRefundClaim{}, &model.SystemWallet{}, &model.WalletTransaction{}, &model.AuditEvent{}); err != nil {
		t.Fatal(err)
	}
	clearCorpPolicyCache()
	oldDB, oldRedis, oldCfg := global.DB, global.Redis, global.Config
	global.DB = db
	global.Redis = nil
	// Explicit legacy 1,000,000 ISK/coin rate: fixed-rate installations must keep
	// producing the same amounts after the rate became a required install config.
	rate := int64(1_000_000)
	global.Config = &config.Config{
		Currency: config.CurrencyConfig{IskPerCredit: &rate},
	}
	t.Cleanup(func() { global.DB = oldDB; global.Redis = oldRedis; global.Config = oldCfg; clearCorpPolicyCache() })
	for _, uid := range []uint{1, 2, 3} {
		seedWalletCapabilityEnabledUserForTests(t, db, uid, int64(uid), 1001)
	}
	setWalletCapabilityPolicyForTests(t, db, 1001, true)
	birthday := time.Now().AddDate(0, 0, -20)
	for _, uid := range []uint{1, 2, 3} {
		if err := db.Model(&model.EveCharacter{}).Where("character_id = ?", uid).Updates(map[string]interface{}{"birthday": birthday, "character_name": []string{"", "Captain", "New Member", "Other Captain"}[uid]}).Error; err != nil {
			t.Fatal(err)
		}
		if err := db.Create(&model.EveCharacterSkill{CharacterID: int64(uid), TotalSP: 1_000_000}).Error; err != nil {
			t.Fatal(err)
		}
	}
	for _, r := range []model.UserRole{{UserID: 1, RoleCode: model.RoleCaptain}, {UserID: 3, RoleCode: model.RoleCaptain}, {UserID: 9, RoleCode: model.RoleAdmin}} {
		if err := db.Create(&r).Error; err != nil {
			t.Fatal(err)
		}
	}
	svc := NewCaptainRefundService()
	if _, err := svc.UpdateSettings(9, CaptainRefundSettings{MaxTotalSP: 10_000_000, MaxAgeDays: 90, TaxRate: 30, AllowedSystemIDs: []int64{30000001}}); err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC()
	start := now.Add(-time.Hour)
	end := now.Add(-time.Minute)
	for i := int64(1); i <= 3; i++ {
		if err := db.Create(&model.EVECharacterWalletJournal{ID: i, CharacterID: i, Amount: 1_000_000, ContextID: 30000001, ContextIDType: "solar_system_id", RefType: "bounty_prizes", Date: start.Add(10 * time.Minute)}).Error; err != nil {
			t.Fatal(err)
		}
	}
	return svc, CaptainRefundRequest{CaptainCharacterID: 1, MemberNames: []string{"new member", "NEW MEMBER", "Missing", "Captain"}, SystemID: 30000001, Start: start, End: end}
}
func TestRefundSubmissionDedupRejectReleaseAndApproval(t *testing.T) {
	db, svc, req := refundTestDB(t)
	preview, err := svc.Calculate(1, req, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	if !preview.CanSubmit || len(preview.Members) != 2 || len(preview.IgnoredNames) != 1 || preview.Reward != 0.6 {
		t.Fatalf("bad preview %+v", preview)
	}
	mentor, err := NewMentorEligibilityService().EvaluateEligibility(2)
	if err != nil || !mentor.IsEligible {
		t.Fatalf("shared mentor rule: %+v %v", mentor, err)
	}
	row, err := svc.Create(1, req)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = svc.Create(1, req); err == nil {
		t.Fatal("duplicate allowed")
	}
	swapped := req
	swapped.CaptainCharacterID = 3
	swapped.MemberNames = []string{"New Member"}
	c, err := svc.Calculate(3, swapped, time.Now())
	if err != nil || c.CanSubmit || len(c.Conflicts) != 1 {
		t.Fatalf("cross captain claim failed %+v %v", c, err)
	}
	if err = svc.Review(9, row.ID, false, ""); err == nil {
		t.Fatal("empty rejection accepted")
	}
	if err = svc.Review(9, row.ID, false, "wrong time"); err != nil {
		t.Fatal(err)
	}
	replacement, err := svc.Create(1, req)
	if err != nil {
		t.Fatal(err)
	}
	if err = svc.Review(9, replacement.ID, true, ""); err != nil {
		t.Fatal(err)
	}
	if err = svc.Review(9, replacement.ID, true, ""); err == nil {
		t.Fatal("repeat approval allowed")
	}
	var wallet model.SystemWallet
	if err = db.Where("user_id = ?", 1).First(&wallet).Error; err != nil || wallet.Balance != 0.6 {
		t.Fatalf("wallet %+v %v", wallet, err)
	}
	var count int64
	db.Model(&model.WalletTransaction{}).Where("ref_type = ?", "captain_refund").Count(&count)
	if count != 1 {
		t.Fatalf("wallet paid %d times", count)
	}
	if _, err = svc.Detail(3, replacement.ID, false); err == nil {
		t.Fatal("other captain can read application")
	}
}
func TestRefundApprovalFailureRollsBack(t *testing.T) {
	db, svc, req := refundTestDB(t)
	row, err := svc.Create(1, req)
	if err != nil {
		t.Fatal(err)
	}
	// Simulate a storage failure during payout after the approval transition.
	if err = db.Callback().Create().Before("gorm:create").Register("refund_fail_wallet", func(tx *gorm.DB) {
		if tx.Statement.Table == "wallet_transaction" {
			_ = tx.AddError(gorm.ErrInvalidTransaction)
		}
	}); err != nil {
		t.Fatal(err)
	}
	if err = svc.Review(9, row.ID, true, ""); err == nil {
		t.Fatal("expected payout failure")
	}
	got, err := svc.Detail(1, row.ID, false)
	if err != nil || got.Status != "pending" {
		t.Fatalf("approval was not rolled back %+v %v", got, err)
	}
	var count int64
	db.Model(&model.CaptainRefundClaim{}).Count(&count)
	if count != 2 {
		t.Fatalf("claims lost on failure: %d", count)
	}
}
func TestRefundInvalidInputsAndSettingsZero(t *testing.T) {
	_, svc, req := refundTestDB(t)
	for _, mutate := range []func(*CaptainRefundRequest){func(r *CaptainRefundRequest) { r.CaptainCharacterID = 2 }, func(r *CaptainRefundRequest) { r.SystemID = 1 }, func(r *CaptainRefundRequest) { r.Start = time.Now().Add(-31 * 24 * time.Hour) }, func(r *CaptainRefundRequest) { r.End = time.Now().Add(time.Hour) }, func(r *CaptainRefundRequest) { r.End = r.Start }} {
		r := req
		mutate(&r)
		if _, err := svc.Calculate(1, r, time.Now()); err == nil {
			t.Fatal("invalid request accepted")
		}
	}
	if _, err := svc.Calculate(2, req, time.Now()); err == nil {
		t.Fatal("non captain accepted")
	}
	cfg, err := svc.UpdateSettings(9, CaptainRefundSettings{AllowedSystemIDs: []int64{30000001}})
	if err != nil || cfg.TaxRate != 0 {
		t.Fatal(err)
	}
	if got := svc.Settings(); got.MaxTotalSP != 0 || got.MaxAgeDays != 0 || got.TaxRate != 0 {
		t.Fatalf("zero settings replaced %+v", got)
	}
	raw, _ := json.Marshal(cfg)
	if len(raw) == 0 {
		t.Fatal("empty settings payload")
	}
}

func TestRefundCompetingCaptainsAndApprovalsPostgres(t *testing.T) {
	db := testutil.Postgres(t)
	svc, req := seedRefundTestDB(t, db)
	// Both captains include the same new member and compete for that member's
	// bounty, using the full service path and a multi-connection PostgreSQL pool.
	req.MemberNames = []string{"New Member"}
	other := req
	other.CaptainCharacterID = 3
	type submission struct {
		application *CaptainRefundView
		err         error
	}
	start := make(chan struct{})
	submissions := make(chan submission, 2)
	requests := []CaptainRefundRequest{req, other}
	for _, request := range requests {
		preview, err := svc.Calculate(uint(request.CaptainCharacterID), request, time.Now())
		if err != nil || !preview.CanSubmit || preview.Reward != 0.6 {
			t.Fatalf("captain %d must be eligible before racing, preview=%+v err=%v", request.CaptainCharacterID, preview, err)
		}
	}
	for _, request := range requests {
		go func() {
			<-start
			app, err := svc.Create(uint(request.CaptainCharacterID), request)
			submissions <- submission{app, err}
		}()
	}
	close(start)
	first, second := <-submissions, <-submissions
	if first.err != nil {
		first, second = second, first
	}
	if first.err != nil || first.application == nil || second.err == nil || second.application != nil {
		t.Fatalf("expected one submitted application and one conflict, got %+v and %+v", first, second)
	}
	id, owner := first.application.ID, first.application.UserID
	var claims []model.CaptainRefundClaim
	if err := db.Order("character_id").Find(&claims).Error; err != nil || len(claims) != 2 {
		t.Fatalf("claims = %+v, err=%v; want only the winning application claims", claims, err)
	}
	for _, claim := range claims {
		if claim.RefundID != id {
			t.Errorf("claim from a losing application persisted: %+v", claim)
		}
	}

	approvals := make(chan error, 2)
	approve := make(chan struct{})
	for range 2 {
		go func() { <-approve; approvals <- svc.Review(9, id, true, "") }()
	}
	close(approve)
	approved, duplicate := <-approvals, <-approvals
	if approved != nil {
		approved, duplicate = duplicate, approved
	}
	if approved != nil || duplicate == nil || duplicate.Error() != "application already reviewed" {
		t.Fatalf("concurrent approval = %v / %v; want success and already-reviewed conflict", approved, duplicate)
	}
	var rows []model.CaptainRefund
	if err := db.Find(&rows).Error; err != nil || len(rows) != 1 || rows[0].ID != id || rows[0].Status != "approved" {
		t.Fatalf("persisted applications = %+v, err=%v; want one approved application", rows, err)
	}
	walletRef := fmt.Sprintf("captain_refund:%d", id)
	var txs []model.WalletTransaction
	if err := db.Find(&txs).Error; err != nil || len(txs) != 1 || txs[0].UserID != owner || txs[0].Amount != 0.6 || txs[0].RefID != walletRef || txs[0].RefType != "captain_refund" {
		t.Fatalf("refund ledger = %+v, err=%v; want a single 0.6 payment to winner %d", txs, err, owner)
	}
	var wallet model.SystemWallet
	if err := db.First(&wallet, "user_id = ?", owner).Error; err != nil || wallet.Balance != 0.6 {
		t.Errorf("winning wallet = %+v, err=%v; want 0.6", wallet, err)
	}
	var audits int64
	if err := db.Model(&model.AuditEvent{}).Where("category = ? AND action = ? AND resource_id = ?", "captain_refund", "approved", fmt.Sprint(id)).Count(&audits).Error; err != nil || audits != 1 {
		t.Errorf("approval audit records = %d, err=%v; want one", audits, err)
	}
}

func TestRefundSnapshotFrozenAndNoEffectiveNewbro(t *testing.T) {
	db, svc, req := refundTestDB(t)
	row, err := svc.Create(1, req)
	if err != nil {
		t.Fatal(err)
	}
	cfg := svc.Settings()
	cfg.TaxRate = 90
	cfg.MaxTotalSP = 0
	if _, err = svc.UpdateSettings(9, cfg); err != nil {
		t.Fatal(err)
	}
	frozen, err := svc.Detail(1, row.ID, false)
	if err != nil || frozen.Calculation.Settings.TaxRate != 30 || frozen.Reward != 0.6 || !frozen.Calculation.Members[1].Eligibility.IsCurrentlyNewbro {
		t.Fatalf("snapshot changed %+v %v", frozen, err)
	}
	// The rate locked at submission survives later rate changes untouched.
	if frozen.Calculation.ISKPerFuxiCoin != 1_000_000 {
		t.Fatalf("submission rate not locked into snapshot: %+v", frozen.Calculation)
	}
	other := int64(500_000)
	oldCfg := global.Config
	global.Config = &config.Config{
		Currency: config.CurrencyConfig{IskPerCredit: &other},
	}
	t.Cleanup(func() { global.Config = oldCfg })
	afterRateChange, err := svc.Detail(1, row.ID, false)
	if err != nil || afterRateChange.Reward != 0.6 || afterRateChange.Calculation.ISKPerFuxiCoin != 1_000_000 {
		t.Fatalf("rate change rewrote a stored application: %+v %v", afterRateChange, err)
	}
	if err = svc.Review(9, row.ID, false, "retry"); err != nil {
		t.Fatal(err)
	}
	if _, err = svc.Create(1, req); err == nil {
		t.Fatal("no newbro accepted")
	}
	cfg.MaxTotalSP = 10_000_000
	if _, err = svc.UpdateSettings(9, cfg); err != nil {
		t.Fatal(err)
	}
	// Newbro exists, but has no matching bounty in the requested window.
	if err = db.Model(&model.EVECharacterWalletJournal{}).Where("character_id = ?", 2).Update("date", req.Start.Add(40*time.Minute)).Error; err != nil {
		t.Fatal(err)
	}
	if _, err = svc.Create(1, req); err == nil {
		t.Fatal("nonparticipating newbro accepted")
	}
}
