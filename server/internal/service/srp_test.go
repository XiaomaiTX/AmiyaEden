package service

import (
	"amiya-eden/config"
	"amiya-eden/global"
	"amiya-eden/internal/model"
	"amiya-eden/internal/repository"
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
)

func TestSlotCategory(t *testing.T) {
	tests := []struct {
		name string
		in   string
		want string
	}{
		{name: "high slot with digit", in: "HiSlot0", want: "HiSlot"},
		{name: "med slot with multiple digits", in: "MedSlot12", want: "MedSlot"},
		{name: "already normalized", in: "Cargo", want: "Cargo"},
		{name: "implant", in: "Implant", want: "Implant"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := slotCategory(tt.in); got != tt.want {
				t.Fatalf("slotCategory(%q) = %q, want %q", tt.in, got, tt.want)
			}
		})
	}
}

func TestSlotCategoryNamesContainRequiredLocales(t *testing.T) {
	requiredCategories := []string{"HiSlot", "MedSlot", "LoSlot", "Cargo"}

	for _, category := range requiredCategories {
		names, ok := slotCategoryNames[category]
		if !ok {
			t.Fatalf("missing slotCategoryNames entry for %q", category)
		}
		if names["zh"] == "" {
			t.Fatalf("missing zh name for %q", category)
		}
		if names["en"] == "" {
			t.Fatalf("missing en name for %q", category)
		}
	}
}

func TestCanManualAutoApproveApplication(t *testing.T) {
	tests := []struct {
		name          string
		selectedFleet string
		app           *model.SrpApplication
		fleet         *model.Fleet
		want          bool
	}{
		{
			name:          "eligible submitted linked app on selected auto approve fleet",
			selectedFleet: "fleet-1",
			app:           &model.SrpApplication{ReviewStatus: model.SrpReviewSubmitted, FleetID: strPtr("fleet-1")},
			fleet:         &model.Fleet{ID: "fleet-1", AutoSrpMode: model.FleetAutoSrpAutoApprove, FleetConfigID: uintPtr(5)},
			want:          true,
		},
		{
			name:  "skip when selected fleet id missing",
			app:   &model.SrpApplication{ReviewStatus: model.SrpReviewSubmitted, FleetID: strPtr("fleet-1")},
			fleet: &model.Fleet{ID: "fleet-1", AutoSrpMode: model.FleetAutoSrpAutoApprove, FleetConfigID: uintPtr(5)},
			want:  false,
		},
		{
			name:          "skip when app fleet does not match selected fleet",
			selectedFleet: "fleet-2",
			app:           &model.SrpApplication{ReviewStatus: model.SrpReviewSubmitted, FleetID: strPtr("fleet-1")},
			fleet:         &model.Fleet{ID: "fleet-1", AutoSrpMode: model.FleetAutoSrpAutoApprove, FleetConfigID: uintPtr(5)},
			want:          false,
		},
		{
			name:          "skip when app is not submitted status",
			selectedFleet: "fleet-1",
			app:           &model.SrpApplication{ReviewStatus: model.SrpReviewApproved, FleetID: strPtr("fleet-1")},
			fleet:         &model.Fleet{ID: "fleet-1", AutoSrpMode: model.FleetAutoSrpAutoApprove, FleetConfigID: uintPtr(5)},
			want:          false,
		},
		{
			name:          "skip when fleet id missing on app",
			selectedFleet: "fleet-1",
			app:           &model.SrpApplication{ReviewStatus: model.SrpReviewSubmitted},
			fleet:         &model.Fleet{ID: "fleet-1", AutoSrpMode: model.FleetAutoSrpAutoApprove, FleetConfigID: uintPtr(5)},
			want:          false,
		},
		{
			name:          "skip when fleet mode is not auto approve",
			selectedFleet: "fleet-1",
			app:           &model.SrpApplication{ReviewStatus: model.SrpReviewSubmitted, FleetID: strPtr("fleet-1")},
			fleet:         &model.Fleet{ID: "fleet-1", AutoSrpMode: model.FleetAutoSrpSubmitOnly, FleetConfigID: uintPtr(5)},
			want:          false,
		},
		{
			name:          "skip when fleet config missing",
			selectedFleet: "fleet-1",
			app:           &model.SrpApplication{ReviewStatus: model.SrpReviewSubmitted, FleetID: strPtr("fleet-1")},
			fleet:         &model.Fleet{ID: "fleet-1", AutoSrpMode: model.FleetAutoSrpAutoApprove},
			want:          false,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := canManualAutoApproveApplication(tt.app, tt.fleet, tt.selectedFleet); got != tt.want {
				t.Fatalf("canManualAutoApproveApplication() = %v, want %v", got, tt.want)
			}
		})
	}
}

func TestApplyAutoApprovalToApplication(t *testing.T) {
	withSrpCreditRateForTests(t, 4_000_000)
	app := &model.SrpApplication{
		RecommendedAmount: 10_000_000,
		FinalAmount:       10_000_000,
		ReviewStatus:      model.SrpReviewSubmitted,
	}
	reviewerID := uint(42)
	reviewedAt := time.Date(2026, time.March, 22, 11, 30, 0, 0, time.UTC)

	applyAutoApprovalToApplication(app, reviewerID, 25_000_000, 12_500_000, reviewedAt)

	if app.RecommendedAmount != 25_000_000 {
		t.Fatalf("recommended_amount = %v, want %v", app.RecommendedAmount, 25_000_000)
	}
	if app.FinalAmount != 12_500_000 {
		t.Fatalf("final_amount = %v, want %v", app.FinalAmount, 12_500_000)
	}
	if app.ReviewStatus != model.SrpReviewApproved {
		t.Fatalf("review_status = %q, want %q", app.ReviewStatus, model.SrpReviewApproved)
	}
	if app.ReviewedBy == nil || *app.ReviewedBy != reviewerID {
		t.Fatalf("reviewed_by = %v, want %d", app.ReviewedBy, reviewerID)
	}
	if app.ReviewedAt == nil || !app.ReviewedAt.Equal(reviewedAt) {
		t.Fatalf("reviewed_at = %v, want %v", app.ReviewedAt, reviewedAt)
	}
	if app.ReviewNote != "补损根据舰队的自动补损设置，已由系统自动批准。" {
		t.Fatalf("review_note = %q, want %q", app.ReviewNote, "补损根据舰队的自动补损设置，已由系统自动批准。")
	}
	if app.LockedIskPerCredit == nil || *app.LockedIskPerCredit != 4_000_000 {
		t.Fatalf("locked_isk_per_credit = %v, want 4000000", app.LockedIskPerCredit)
	}
}

func TestAutoApproveReviewNote(t *testing.T) {
	got := autoApproveReviewNote()
	want := "补损根据舰队的自动补损设置，已由系统自动批准。"
	if got != want {
		t.Fatalf("autoApproveReviewNote() = %q, want %q", got, want)
	}
}

func TestIsDuplicateSrpApplicationError(t *testing.T) {
	tests := []struct {
		name string
		err  error
		want bool
	}{
		{name: "postgres duplicate key", err: errors.New("duplicate key value violates unique constraint"), want: true},
		{name: "sqlite UNIQUE constraint", err: errors.New("UNIQUE constraint failed: srp_application.killmail_id"), want: true},
		{name: "mysql Duplicate entry", err: errors.New("Duplicate entry '123' for key 'idx_km_char'"), want: true},
		{name: "unrelated error", err: errors.New("connection refused"), want: false},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := isDuplicateSrpApplicationError(tt.err); got != tt.want {
				t.Fatalf("isDuplicateSrpApplicationError(%q) = %v, want %v", tt.err, got, tt.want)
			}
		})
	}
}

func TestConvertSrpAmountToFuxiCoin(t *testing.T) {
	tests := []struct {
		name   string
		isk    float64
		rate   int64
		expect float64
	}{
		{name: "rounds down to two decimals", isk: 1_234_567, rate: 1_000_000, expect: 1.23},
		{name: "rounds up to two decimals", isk: 1_235_678, rate: 1_000_000, expect: 1.24},
		{name: "whole million maps to whole coin", isk: 20_000_000, rate: 1_000_000, expect: 20},
		{name: "small amount keeps two decimals", isk: 499_000, rate: 1_000_000, expect: 0.50},
		{name: "explicit rate converts per unit", isk: 2_500_000, rate: 5_000_000, expect: 0.50},
		{name: "explicit rate rounds to two decimals", isk: 7_000_000, rate: 3_000_000, expect: 2.33},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := convertSrpAmountToFuxiCoin(tt.isk, tt.rate); got != tt.expect {
				t.Fatalf("convertSrpAmountToFuxiCoin(%v, %v) = %v, want %v", tt.isk, tt.rate, got, tt.expect)
			}
		})
	}
}

func TestAutoSrpApplyRecommendationMultiplier(t *testing.T) {
	db := newCorpPolicyTestDB(t)
	originalDB := global.DB
	global.DB = db
	defer func() { global.DB = originalDB }()

	policySvc := NewCorporationPolicyService()
	if err := policySvc.UpdatePolicies(CorporationPolicyConfig{
		Version:     1,
		DefaultMode: "deny",
		Policies: []CorporationPolicy{{
			CorporationID: 1001,
			Rules: map[string]any{
				CorpRuleSRPRecommendationMultiplier: 0.5,
			},
		}},
	}); err != nil {
		t.Fatalf("update policies: %v", err)
	}

	autoSvc := NewAutoSrpService()
	amount := autoSvc.applyRecommendationMultiplier(&model.EveKillmailList{CorporationID: 1001}, 20_000_000)
	if amount != 10_000_000 {
		t.Fatalf("multiplied amount = %v, want %v", amount, 10_000_000)
	}

	if err := policySvc.UpdatePolicies(CorporationPolicyConfig{
		Version:     1,
		DefaultMode: "deny",
		Policies: []CorporationPolicy{{
			CorporationID: 1001,
			Rules: map[string]any{
				CorpRuleSRPRecommendationMultiplier: 2.0,
			},
		}},
	}); err != nil {
		t.Fatalf("update invalid multiplier policy: %v", err)
	}
	unchanged := autoSvc.applyRecommendationMultiplier(&model.EveKillmailList{CorporationID: 1001}, 20_000_000)
	if unchanged != 20_000_000 {
		t.Fatalf("invalid multiplier fallback amount = %v, want %v", unchanged, 20_000_000)
	}
}

func TestBuildSrpPayoutWalletReason(t *testing.T) {
	app := &model.SrpApplication{ID: 42, ShipName: "Guardian"}

	withFleet := buildSrpPayoutWalletReason(app, "钛舰集结")
	if withFleet != "SRP#42 Guardian | 钛舰集结" {
		t.Fatalf("buildSrpPayoutWalletReason() with fleet = %q", withFleet)
	}

	withoutFleet := buildSrpPayoutWalletReason(app, "")
	if withoutFleet != "SRP#42 Guardian" {
		t.Fatalf("buildSrpPayoutWalletReason() without fleet = %q", withoutFleet)
	}
}

func TestBuildSinglePayoutMailBodyUsesLocalizedShipNamesAndRemark(t *testing.T) {
	app := &model.SrpApplication{
		CharacterName: "Pilot One",
		KillmailID:    880001,
		KillmailTime:  time.Date(2026, time.April, 12, 10, 30, 0, 0, time.UTC),
		FinalAmount:   12_345_678,
		Note:          "请尽快处理",
		ReviewNote:    "已核实属实",
	}

	body := buildSinglePayoutMailBody(app, "海燕护航", localizedMailText{
		ZH: "守卫级",
		EN: "Guardian",
	})

	if !strings.Contains(body, "关联舰队：海燕护航") {
		t.Fatalf("expected Chinese fleet title in body, got %q", body)
	}
	if !strings.Contains(body, "损失舰船：守卫级") {
		t.Fatalf("expected Chinese ship name in body, got %q", body)
	}
	if !strings.Contains(body, "Ship Lost: Guardian") {
		t.Fatalf("expected English ship name in body, got %q", body)
	}
	if !strings.Contains(body, "申请备注：请尽快处理") {
		t.Fatalf("expected Chinese application note in body, got %q", body)
	}
	if !strings.Contains(body, "审批备注：已核实属实") {
		t.Fatalf("expected Chinese review note in body, got %q", body)
	}
	if !strings.Contains(body, "Application Note: 请尽快处理") {
		t.Fatalf("expected English application note label in body, got %q", body)
	}
	if !strings.Contains(body, "Review Note: 已核实属实") {
		t.Fatalf("expected English review note label in body, got %q", body)
	}
}

func TestBuildBatchPayoutMailContentUsesLocalizedShipNamesAndRemark(t *testing.T) {
	apps := []*model.SrpApplication{
		{
			ID:            1,
			CharacterName: "Pilot One",
			ShipTypeID:    22436,
			KillmailID:    880001,
			KillmailTime:  time.Date(2026, time.April, 12, 10, 30, 0, 0, time.UTC),
			FinalAmount:   10_000_000,
			Note:          "第一条备注",
			ReviewNote:    "第一条审批备注",
		},
	}

	subject, body := buildBatchPayoutMailContent(
		apps,
		map[uint]string{1: "海燕护航"},
		map[int64]localizedMailText{
			22436: {
				ZH: "守卫级",
				EN: "Guardian",
			},
		},
	)

	if !strings.Contains(subject, "Pilot One") {
		t.Fatalf("expected subject to include recipient name, got %q", subject)
	}
	if !strings.Contains(body, "损失舰船：守卫级") {
		t.Fatalf("expected Chinese ship name in batch body, got %q", body)
	}
	if !strings.Contains(body, "Ship Lost: Guardian") {
		t.Fatalf("expected English ship name in batch body, got %q", body)
	}
	if !strings.Contains(body, "申请备注：第一条备注") {
		t.Fatalf("expected Chinese application note in batch body, got %q", body)
	}
	if !strings.Contains(body, "审批备注：第一条审批备注") {
		t.Fatalf("expected Chinese review note in batch body, got %q", body)
	}
	if !strings.Contains(body, "Application Note: 第一条备注") {
		t.Fatalf("expected English application note in batch body, got %q", body)
	}
	if !strings.Contains(body, "Review Note: 第一条审批备注") {
		t.Fatalf("expected English review note in batch body, got %q", body)
	}
}

func TestPayoutFuxiCoinModeCreditsWalletAndMarksApplicationPaid(t *testing.T) {
	db := newSrpServiceTestDB(t)
	oldDB := global.DB
	global.DB = db
	withSrpCreditRateForTests(t, 1_000_000)
	t.Cleanup(func() { global.DB = oldDB })
	if err := db.Create(&model.SystemConfig{Key: model.SysConfigSalarySRP, Value: "10"}).Error; err != nil {
		t.Fatal(err)
	}

	fleetID := "fleet-fuxi"
	if err := db.Create(&model.Fleet{
		ID:              fleetID,
		Title:           "海燕护航",
		StartAt:         time.Date(2026, time.March, 1, 12, 0, 0, 0, time.UTC),
		EndAt:           time.Date(2026, time.March, 1, 15, 0, 0, 0, time.UTC),
		Importance:      model.FleetImportanceCTA,
		FCUserID:        7,
		FCCharacterID:   90000001,
		FCCharacterName: "FC One",
		AutoSrpMode:     model.FleetAutoSrpDisabled,
	}).Error; err != nil {
		t.Fatalf("create fleet: %v", err)
	}

	app := &model.SrpApplication{
		UserID:             101,
		CharacterID:        90001001,
		CharacterName:      "Pilot One",
		KillmailID:         880001,
		FleetID:            &fleetID,
		ShipTypeID:         22436,
		ShipName:           "Guardian",
		SolarSystemID:      30000142,
		KillmailTime:       time.Date(2026, time.March, 2, 1, 0, 0, 0, time.UTC),
		RecommendedAmount:  2_350_000,
		FinalAmount:        2_350_000,
		ReviewStatus:       model.SrpReviewApproved,
		PayoutStatus:       model.SrpPayoutNotPaid,
		LockedIskPerCredit: srpInt64Ptr(1_000_000),
	}
	if err := db.Create(app).Error; err != nil {
		t.Fatalf("create app: %v", err)
	}

	svc := newSrpServiceForTests()
	mailAttempted := false
	svc.payoutMailSender = func(ctx context.Context, payerID uint, apps []*model.SrpApplication) (MailAttemptSummary, error) {
		mailAttempted = true
		if payerID != 77 {
			t.Fatalf("payerID = %d, want 77", payerID)
		}
		if len(apps) != 1 || apps[0].ID != app.ID {
			t.Fatalf("unexpected apps payload: %#v", apps)
		}
		return MailAttemptSummary{
			MailSenderCharacterID:      90000077,
			MailSenderCharacterName:    "Officer Main",
			MailRecipientCharacterID:   90001001,
			MailRecipientCharacterName: "Pilot Main",
		}, errors.New("mail failed")
	}
	paidApp, mailSummary, err := svc.Payout(77, []string{model.RoleAdmin}, app.ID, &SrpPayoutRequest{Mode: SrpPayoutModeFuxiCoin})
	if err != nil {
		t.Fatalf("Payout() error = %v", err)
	}
	if !mailAttempted {
		t.Fatal("expected payout mail attempt after successful fuxi payout")
	}
	if !strings.Contains(mailSummary.MailError, "mail failed") {
		t.Fatalf("mailError = %q, want to contain %q", mailSummary.MailError, "mail failed")
	}
	if mailSummary.MailSenderCharacterID != 90000077 || mailSummary.MailRecipientCharacterID != 90001001 {
		t.Fatalf("unexpected mail summary: %#v", mailSummary)
	}

	if paidApp.PayoutStatus != model.SrpPayoutPaid {
		t.Fatalf("payout_status = %q, want %q", paidApp.PayoutStatus, model.SrpPayoutPaid)
	}
	if paidApp.PaidBy == nil || *paidApp.PaidBy != 77 {
		t.Fatalf("paid_by = %v, want 77", paidApp.PaidBy)
	}

	var wallet model.SystemWallet
	if err := db.Where("user_id = ?", app.UserID).First(&wallet).Error; err != nil {
		t.Fatalf("load wallet: %v", err)
	}
	if wallet.Balance != 2.35 {
		t.Fatalf("wallet balance = %v, want 2.35", wallet.Balance)
	}

	var txs []model.WalletTransaction
	if err := db.Order("id ASC").Find(&txs).Error; err != nil {
		t.Fatalf("load wallet transactions: %v", err)
	}
	if len(txs) != 2 {
		t.Fatalf("wallet transaction count = %d, want 2", len(txs))
	}
	tx := txs[0]
	if tx.Amount != 2.35 {
		t.Fatalf("wallet tx amount = %v, want 2.35", tx.Amount)
	}
	if tx.RefType != model.WalletRefSrpPayout {
		t.Fatalf("wallet tx ref_type = %q, want %q", tx.RefType, model.WalletRefSrpPayout)
	}
	if tx.RefID != fmt.Sprintf("srp:%d", app.ID) {
		t.Fatalf("wallet tx ref_id = %q, want %q", tx.RefID, fmt.Sprintf("srp:%d", app.ID))
	}
	wantReason := fmt.Sprintf("SRP#%d Guardian | 海燕护航", app.ID)
	if tx.Reason != wantReason {
		t.Fatalf("wallet tx reason = %q, want %q", tx.Reason, wantReason)
	}
	if txs[1].UserID != 77 || txs[1].RefType != model.WalletRefSRPSalary || txs[1].Amount != 10 {
		t.Fatalf("SRP salary: %+v", txs[1])
	}
}

func TestPayoutManualTransferIgnoresPayoutMailErrors(t *testing.T) {
	db := newSrpServiceTestDB(t)
	oldDB := global.DB
	global.DB = db
	t.Cleanup(func() { global.DB = oldDB })

	app := &model.SrpApplication{
		UserID:            101,
		CharacterID:       90001001,
		CharacterName:     "Pilot One",
		KillmailID:        880011,
		ShipTypeID:        22436,
		ShipName:          "Guardian",
		SolarSystemID:     30000142,
		KillmailTime:      time.Date(2026, time.March, 2, 1, 0, 0, 0, time.UTC),
		RecommendedAmount: 2_350_000,
		FinalAmount:       2_350_000,
		ReviewStatus:      model.SrpReviewApproved,
		PayoutStatus:      model.SrpPayoutNotPaid,
	}
	if err := db.Create(app).Error; err != nil {
		t.Fatalf("create app: %v", err)
	}

	svc := newSrpServiceForTests()
	mailAttempted := false
	svc.payoutMailSender = func(ctx context.Context, payerID uint, apps []*model.SrpApplication) (MailAttemptSummary, error) {
		mailAttempted = true
		if payerID != 77 {
			t.Fatalf("payerID = %d, want 77", payerID)
		}
		if len(apps) != 1 || apps[0].ID != app.ID {
			t.Fatalf("unexpected apps payload: %#v", apps)
		}
		return MailAttemptSummary{
			MailSenderCharacterID:      90000077,
			MailSenderCharacterName:    "Officer Main",
			MailRecipientCharacterID:   90001001,
			MailRecipientCharacterName: "Pilot Main",
		}, errors.New("mail failed")
	}

	paidApp, mailSummary, err := svc.Payout(77, []string{model.RoleAdmin}, app.ID, &SrpPayoutRequest{Mode: SrpPayoutModeManualTransfer})
	if err != nil {
		t.Fatalf("Payout() error = %v", err)
	}
	if !mailAttempted {
		t.Fatal("expected payout mail attempt after successful payout")
	}
	if !strings.Contains(mailSummary.MailError, "mail failed") {
		t.Fatalf("mailError = %q, want to contain %q", mailSummary.MailError, "mail failed")
	}
	if paidApp.PayoutStatus != model.SrpPayoutPaid {
		t.Fatalf("payout_status = %q, want %q", paidApp.PayoutStatus, model.SrpPayoutPaid)
	}

	var stored model.SrpApplication
	if err := db.First(&stored, app.ID).Error; err != nil {
		t.Fatalf("reload app: %v", err)
	}
	if stored.PayoutStatus != model.SrpPayoutPaid {
		t.Fatalf("stored payout_status = %q, want %q", stored.PayoutStatus, model.SrpPayoutPaid)
	}
	if stored.PaidBy == nil || *stored.PaidBy != 77 {
		t.Fatalf("stored paid_by = %v, want 77", stored.PaidBy)
	}
}

func TestBatchPayoutAsFuxiCoinCreditsApprovedRequestsAcrossUsers(t *testing.T) {
	db := newSrpServiceTestDB(t)
	oldDB := global.DB
	global.DB = db
	withSrpCreditRateForTests(t, 1_000_000)
	if err := db.Create(&model.SystemConfig{Key: model.SysConfigSalarySRP, Value: "10"}).Error; err != nil {
		t.Fatal(err)
	}
	seedWalletCapabilityEnabledUserForTests(t, db, 88, 90000088, 1001)
	t.Cleanup(func() { global.DB = oldDB })

	fleetID := "fleet-batch"
	if err := db.Create(&model.Fleet{
		ID:              fleetID,
		Title:           "远征夜巡",
		StartAt:         time.Date(2026, time.March, 10, 12, 0, 0, 0, time.UTC),
		EndAt:           time.Date(2026, time.March, 10, 15, 0, 0, 0, time.UTC),
		Importance:      model.FleetImportanceCTA,
		FCUserID:        9,
		FCCharacterID:   90000002,
		FCCharacterName: "FC Two",
		AutoSrpMode:     model.FleetAutoSrpDisabled,
	}).Error; err != nil {
		t.Fatalf("create fleet: %v", err)
	}

	apps := []*model.SrpApplication{
		{
			UserID:             201,
			CharacterID:        90002001,
			CharacterName:      "Pilot A",
			KillmailID:         880101,
			FleetID:            &fleetID,
			ShipTypeID:         111,
			ShipName:           "Scimitar",
			SolarSystemID:      30000142,
			KillmailTime:       time.Date(2026, time.March, 10, 12, 30, 0, 0, time.UTC),
			RecommendedAmount:  1_250_000,
			FinalAmount:        1_250_000,
			ReviewStatus:       model.SrpReviewApproved,
			PayoutStatus:       model.SrpPayoutNotPaid,
			LockedIskPerCredit: srpInt64Ptr(1_000_000),
		},
		{
			UserID:             202,
			CharacterID:        90002002,
			CharacterName:      "Pilot B",
			KillmailID:         880102,
			ShipTypeID:         222,
			ShipName:           "Basilisk",
			SolarSystemID:      30000142,
			KillmailTime:       time.Date(2026, time.March, 10, 12, 40, 0, 0, time.UTC),
			RecommendedAmount:  2_500_000,
			FinalAmount:        2_500_000,
			ReviewStatus:       model.SrpReviewApproved,
			PayoutStatus:       model.SrpPayoutNotPaid,
			LockedIskPerCredit: srpInt64Ptr(1_000_000),
		},
		{
			UserID:             201,
			CharacterID:        90002003,
			CharacterName:      "Pilot C",
			KillmailID:         880103,
			ShipTypeID:         333,
			ShipName:           "Oneiros",
			SolarSystemID:      30000142,
			KillmailTime:       time.Date(2026, time.March, 10, 12, 50, 0, 0, time.UTC),
			RecommendedAmount:  500_000,
			FinalAmount:        500_000,
			ReviewStatus:       model.SrpReviewApproved,
			PayoutStatus:       model.SrpPayoutNotPaid,
			LockedIskPerCredit: srpInt64Ptr(1_000_000),
		},
		{
			UserID:            203,
			CharacterID:       90002004,
			CharacterName:     "Pilot D",
			KillmailID:        880104,
			ShipTypeID:        444,
			ShipName:          "Guardian",
			SolarSystemID:     30000142,
			KillmailTime:      time.Date(2026, time.March, 10, 13, 0, 0, 0, time.UTC),
			RecommendedAmount: 3_000_000,
			FinalAmount:       3_000_000,
			ReviewStatus:      model.SrpReviewSubmitted,
			PayoutStatus:      model.SrpPayoutNotPaid,
		},
	}
	for _, app := range apps {
		if err := db.Create(app).Error; err != nil {
			t.Fatalf("create app %d: %v", app.KillmailID, err)
		}
	}

	svc := newSrpServiceForTests()
	mailAttempted := false
	svc.payoutMailSender = func(ctx context.Context, payerID uint, selectedApps []*model.SrpApplication) (MailAttemptSummary, error) {
		mailAttempted = true
		if payerID != 88 {
			t.Fatalf("payerID = %d, want 88", payerID)
		}
		if len(selectedApps) != 3 {
			t.Fatalf("mail app count = %d, want 3", len(selectedApps))
		}
		return MailAttemptSummary{
			MailSenderCharacterID:      90000088,
			MailSenderCharacterName:    "Officer Main",
			MailRecipientCharacterID:   90002001,
			MailRecipientCharacterName: "Pilot A Main",
		}, errors.New("mail failed")
	}
	summary, mailSummary, err := svc.BatchPayoutAsFuxiCoin(88, []string{model.RoleAdmin})
	if err != nil {
		t.Fatalf("BatchPayoutAsFuxiCoin() error = %v", err)
	}
	if !mailAttempted {
		t.Fatal("expected payout mail attempt after successful fuxi batch payout")
	}
	if !strings.Contains(mailSummary.MailError, "mail failed") {
		t.Fatalf("mailError = %q, want to contain %q", mailSummary.MailError, "mail failed")
	}

	if summary.ApplicationCount != 3 {
		t.Fatalf("application_count = %d, want 3", summary.ApplicationCount)
	}
	if summary.UserCount != 2 {
		t.Fatalf("user_count = %d, want 2", summary.UserCount)
	}
	if summary.TotalFuxiCoin != 4.25 {
		t.Fatalf("total_fuxi_coin = %v, want 4.25", summary.TotalFuxiCoin)
	}

	var paidCount int64
	if err := db.Model(&model.SrpApplication{}).
		Where("payout_status = ?", model.SrpPayoutPaid).
		Count(&paidCount).Error; err != nil {
		t.Fatalf("count paid apps: %v", err)
	}
	if paidCount != 3 {
		t.Fatalf("paid app count = %d, want 3", paidCount)
	}

	var wallet201 model.SystemWallet
	if err := db.Where("user_id = ?", 201).First(&wallet201).Error; err != nil {
		t.Fatalf("load wallet 201: %v", err)
	}
	if wallet201.Balance != 1.75 {
		t.Fatalf("wallet 201 balance = %v, want 1.75", wallet201.Balance)
	}

	var wallet202 model.SystemWallet
	if err := db.Where("user_id = ?", 202).First(&wallet202).Error; err != nil {
		t.Fatalf("load wallet 202: %v", err)
	}
	if wallet202.Balance != 2.50 {
		t.Fatalf("wallet 202 balance = %v, want 2.50", wallet202.Balance)
	}

	var txCount int64
	if err := db.Model(&model.WalletTransaction{}).Count(&txCount).Error; err != nil {
		t.Fatalf("count wallet txs: %v", err)
	}
	if txCount != 4 {
		t.Fatalf("wallet transaction count = %d, want 4", txCount)
	}
}

func TestBatchPayoutByUserIgnoresPayoutMailErrors(t *testing.T) {
	db := newSrpServiceTestDB(t)
	oldDB := global.DB
	global.DB = db
	seedWalletCapabilityEnabledUserForTests(t, db, 88, 90000088, 1001)
	t.Cleanup(func() { global.DB = oldDB })

	seedWalletCapabilityEnabledUserForTests(t, db, 201, 90002001, 1001)
	if err := db.Model(&model.User{}).Where("id = ?", 201).Updates(map[string]any{
		"nickname": "Pilot A",
	}).Error; err != nil {
		t.Fatalf("create user: %v", err)
	}
	if err := db.Model(&model.EveCharacter{}).Where("character_id = ?", 90002001).Updates(map[string]any{
		"character_name": "Pilot A Main",
		"user_id":        uint(201),
		"token_expiry":   time.Now().Add(time.Hour),
	}).Error; err != nil {
		t.Fatalf("create character: %v", err)
	}

	apps := []*model.SrpApplication{
		{
			UserID:            201,
			CharacterID:       90002011,
			CharacterName:     "Pilot A",
			KillmailID:        880301,
			ShipTypeID:        111,
			ShipName:          "Scimitar",
			SolarSystemID:     30000142,
			KillmailTime:      time.Date(2026, time.March, 10, 12, 30, 0, 0, time.UTC),
			RecommendedAmount: 1_250_000,
			FinalAmount:       1_250_000,
			ReviewStatus:      model.SrpReviewApproved,
			PayoutStatus:      model.SrpPayoutNotPaid,
		},
		{
			UserID:            201,
			CharacterID:       90002012,
			CharacterName:     "Pilot A Alt",
			KillmailID:        880302,
			ShipTypeID:        222,
			ShipName:          "Basilisk",
			SolarSystemID:     30000142,
			KillmailTime:      time.Date(2026, time.March, 10, 12, 40, 0, 0, time.UTC),
			RecommendedAmount: 750_000,
			FinalAmount:       750_000,
			ReviewStatus:      model.SrpReviewApproved,
			PayoutStatus:      model.SrpPayoutNotPaid,
		},
		{
			UserID:            201,
			CharacterID:       90002013,
			CharacterName:     "Pilot A Pending",
			KillmailID:        880303,
			ShipTypeID:        333,
			ShipName:          "Oneiros",
			SolarSystemID:     30000142,
			KillmailTime:      time.Date(2026, time.March, 10, 12, 50, 0, 0, time.UTC),
			RecommendedAmount: 500_000,
			FinalAmount:       500_000,
			ReviewStatus:      model.SrpReviewSubmitted,
			PayoutStatus:      model.SrpPayoutNotPaid,
		},
		{
			UserID:            202,
			CharacterID:       90002014,
			CharacterName:     "Pilot B",
			KillmailID:        880304,
			ShipTypeID:        444,
			ShipName:          "Guardian",
			SolarSystemID:     30000142,
			KillmailTime:      time.Date(2026, time.March, 10, 13, 0, 0, 0, time.UTC),
			RecommendedAmount: 900_000,
			FinalAmount:       900_000,
			ReviewStatus:      model.SrpReviewApproved,
			PayoutStatus:      model.SrpPayoutNotPaid,
		},
	}
	for _, app := range apps {
		if err := db.Create(app).Error; err != nil {
			t.Fatalf("create app %d: %v", app.KillmailID, err)
		}
	}

	svc := newSrpServiceForTests()
	mailAttempted := false
	svc.payoutMailSender = func(ctx context.Context, payerID uint, selectedApps []*model.SrpApplication) (MailAttemptSummary, error) {
		mailAttempted = true
		if payerID != 88 {
			t.Fatalf("payerID = %d, want 88", payerID)
		}
		if len(selectedApps) != 2 {
			t.Fatalf("mail app count = %d, want 2", len(selectedApps))
		}
		return MailAttemptSummary{
			MailSenderCharacterID:      90000088,
			MailSenderCharacterName:    "Officer Main",
			MailRecipientCharacterID:   90002001,
			MailRecipientCharacterName: "Pilot A Main",
		}, errors.New("mail failed")
	}

	summary, mailSummary, err := svc.BatchPayoutByUser(88, []string{model.RoleAdmin}, 201)
	if err != nil {
		t.Fatalf("BatchPayoutByUser() error = %v", err)
	}
	if !mailAttempted {
		t.Fatal("expected payout mail attempt after successful batch payout")
	}
	if !strings.Contains(mailSummary.MailError, "mail failed") {
		t.Fatalf("mailError = %q, want to contain %q", mailSummary.MailError, "mail failed")
	}
	if summary.UserID != 201 {
		t.Fatalf("summary user_id = %d, want 201", summary.UserID)
	}
	if summary.ApplicationCount != 2 {
		t.Fatalf("summary application_count = %d, want 2", summary.ApplicationCount)
	}
	if summary.TotalAmount != 2_000_000 {
		t.Fatalf("summary total_amount = %v, want 2000000", summary.TotalAmount)
	}
	if summary.MainCharacterName != "Pilot A Main" {
		t.Fatalf("summary main_character_name = %q, want %q", summary.MainCharacterName, "Pilot A Main")
	}

	var paidCount int64
	if err := db.Model(&model.SrpApplication{}).
		Where("user_id = ? AND payout_status = ?", 201, model.SrpPayoutPaid).
		Count(&paidCount).Error; err != nil {
		t.Fatalf("count paid apps: %v", err)
	}
	if paidCount != 2 {
		t.Fatalf("paid app count = %d, want 2", paidCount)
	}

	var otherUserPaidCount int64
	if err := db.Model(&model.SrpApplication{}).
		Where("user_id = ? AND payout_status = ?", 202, model.SrpPayoutPaid).
		Count(&otherUserPaidCount).Error; err != nil {
		t.Fatalf("count other user paid apps: %v", err)
	}
	if otherUserPaidCount != 0 {
		t.Fatalf("other user paid app count = %d, want 0", otherUserPaidCount)
	}
}

func TestPayoutAsFuxiCoinStoresPayerAsWalletOperator(t *testing.T) {
	db := newSrpServiceTestDB(t)
	originalDB := global.DB
	global.DB = db
	withSrpCreditRateForTests(t, 1_000_000)
	defer func() { global.DB = originalDB }()
	if err := db.Create(&model.SystemConfig{Key: model.SysConfigSalarySRP, Value: "10"}).Error; err != nil {
		t.Fatal(err)
	}

	app := &model.SrpApplication{
		UserID:             201,
		CharacterID:        90002001,
		CharacterName:      "Pilot A",
		KillmailID:         880201,
		ShipTypeID:         111,
		ShipName:           "Scimitar",
		SolarSystemID:      30000142,
		KillmailTime:       time.Date(2026, time.March, 10, 12, 30, 0, 0, time.UTC),
		RecommendedAmount:  1_250_000,
		FinalAmount:        1_250_000,
		ReviewStatus:       model.SrpReviewApproved,
		PayoutStatus:       model.SrpPayoutNotPaid,
		LockedIskPerCredit: srpInt64Ptr(1_000_000),
	}
	if err := db.Create(app).Error; err != nil {
		t.Fatalf("create app: %v", err)
	}

	svc := newSrpServiceForTests()
	if _, _, err := svc.Payout(77, []string{model.RoleAdmin}, app.ID, &SrpPayoutRequest{Mode: SrpPayoutModeFuxiCoin}); err != nil {
		t.Fatalf("Payout() error = %v", err)
	}

	var txs []model.WalletTransaction
	if err := db.Order("id ASC").Find(&txs).Error; err != nil {
		t.Fatalf("load wallet transactions: %v", err)
	}
	if len(txs) != 2 {
		t.Fatalf("wallet transaction count = %d, want 2", len(txs))
	}
	if txs[0].OperatorID != 77 {
		t.Fatalf("wallet transaction operator_id = %d, want 77", txs[0].OperatorID)
	}
	if txs[1].UserID != 77 || txs[1].RefType != model.WalletRefSRPSalary || txs[1].Amount != 10 {
		t.Fatalf("SRP salary: %+v", txs[1])
	}
}

func TestSubmitApplicationResubmitsRejectedApplicationAndClearsReviewFields(t *testing.T) {
	db := newSrpServiceTestDB(t)
	oldDB := global.DB
	global.DB = db
	t.Cleanup(func() { global.DB = oldDB })

	now := time.Now().UTC()
	if err := db.Create(&model.EveCharacter{
		CharacterID:   90001001,
		CharacterName: "Pilot One",
		UserID:        42,
	}).Error; err != nil {
		t.Fatalf("create character: %v", err)
	}
	if err := db.Create(&model.EveKillmailList{
		KillmailID:    880111,
		KillmailHash:  "hash-880111",
		KillmailTime:  now.Add(-1 * time.Hour),
		CharacterID:   90001001,
		ShipTypeID:    22436,
		SolarSystemID: 30000142,
	}).Error; err != nil {
		t.Fatalf("create killmail: %v", err)
	}
	if err := db.Create(&model.EveCharacterKillmail{
		CharacterID: 90001001,
		KillmailID:  880111,
		Victim:      true,
	}).Error; err != nil {
		t.Fatalf("create character killmail link: %v", err)
	}
	if err := db.Create(&model.SrpShipPrice{
		ShipTypeID: 22436,
		ShipName:   "Guardian",
		Amount:     12_000_000,
		CreatedBy:  1,
		UpdatedBy:  1,
	}).Error; err != nil {
		t.Fatalf("create srp ship price: %v", err)
	}

	reviewerID := uint(99)
	reviewedAt := now.Add(-30 * time.Minute)
	app := &model.SrpApplication{
		UserID:             42,
		CharacterID:        90001001,
		CharacterName:      "Pilot One",
		KillmailID:         880111,
		ShipTypeID:         22436,
		SolarSystemID:      30000142,
		KillmailTime:       now.Add(-1 * time.Hour),
		Note:               "old note",
		RecommendedAmount:  1,
		FinalAmount:        2,
		ReviewStatus:       model.SrpReviewRejected,
		PayoutStatus:       model.SrpPayoutNotPaid,
		ReviewNote:         "old reject",
		ReviewedBy:         &reviewerID,
		ReviewedAt:         &reviewedAt,
		LockedIskPerCredit: srpInt64Ptr(3_000_000),
	}
	if err := db.Create(app).Error; err != nil {
		t.Fatalf("create srp application: %v", err)
	}

	svc := newSrpServiceForTests()
	resubmitted, err := svc.SubmitApplication(42, &SubmitApplicationRequest{
		CharacterID: 90001001,
		KillmailID:  880111,
		Note:        "new note",
	})
	if err != nil {
		t.Fatalf("SubmitApplication() error = %v", err)
	}
	if resubmitted.ID != app.ID {
		t.Fatalf("resubmitted id = %d, want %d", resubmitted.ID, app.ID)
	}
	if resubmitted.ReviewStatus != model.SrpReviewSubmitted {
		t.Fatalf("review_status = %q, want %q", resubmitted.ReviewStatus, model.SrpReviewSubmitted)
	}
	if resubmitted.ReviewNote != "" {
		t.Fatalf("review_note = %q, want empty", resubmitted.ReviewNote)
	}
	if resubmitted.ReviewedBy != nil || resubmitted.ReviewedAt != nil {
		t.Fatalf("review fields not cleared: reviewed_by=%v reviewed_at=%v", resubmitted.ReviewedBy, resubmitted.ReviewedAt)
	}
	if resubmitted.Note != "new note" {
		t.Fatalf("note = %q, want %q", resubmitted.Note, "new note")
	}
	if resubmitted.RecommendedAmount != 12_000_000 || resubmitted.FinalAmount != 12_000_000 {
		t.Fatalf("amounts = (%v,%v), want (12000000,12000000)", resubmitted.RecommendedAmount, resubmitted.FinalAmount)
	}
}

func TestSubmitApplicationRejectsResubmitWhenExistingApplicationIsNotRejected(t *testing.T) {
	tests := []struct {
		name         string
		reviewStatus string
		payoutStatus string
	}{
		{name: "submitted", reviewStatus: model.SrpReviewSubmitted, payoutStatus: model.SrpPayoutNotPaid},
		{name: "approved", reviewStatus: model.SrpReviewApproved, payoutStatus: model.SrpPayoutNotPaid},
		{name: "paid", reviewStatus: model.SrpReviewApproved, payoutStatus: model.SrpPayoutPaid},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			db := newSrpServiceTestDB(t)
			oldDB := global.DB
			global.DB = db
			t.Cleanup(func() { global.DB = oldDB })

			now := time.Now().UTC()
			if err := db.Create(&model.EveCharacter{
				CharacterID:   90001001,
				CharacterName: "Pilot One",
				UserID:        42,
			}).Error; err != nil {
				t.Fatalf("create character: %v", err)
			}
			if err := db.Create(&model.EveKillmailList{
				KillmailID:    880112,
				KillmailHash:  "hash-880112",
				KillmailTime:  now.Add(-1 * time.Hour),
				CharacterID:   90001001,
				ShipTypeID:    22436,
				SolarSystemID: 30000142,
			}).Error; err != nil {
				t.Fatalf("create killmail: %v", err)
			}
			if err := db.Create(&model.EveCharacterKillmail{
				CharacterID: 90001001,
				KillmailID:  880112,
				Victim:      true,
			}).Error; err != nil {
				t.Fatalf("create character killmail link: %v", err)
			}
			if err := db.Create(&model.SrpApplication{
				UserID:            42,
				CharacterID:       90001001,
				CharacterName:     "Pilot One",
				KillmailID:        880112,
				ShipTypeID:        22436,
				SolarSystemID:     30000142,
				KillmailTime:      now.Add(-1 * time.Hour),
				ReviewStatus:      tt.reviewStatus,
				PayoutStatus:      tt.payoutStatus,
				RecommendedAmount: 1,
				FinalAmount:       1,
			}).Error; err != nil {
				t.Fatalf("create srp application: %v", err)
			}

			svc := newSrpServiceForTests()
			_, err := svc.SubmitApplication(42, &SubmitApplicationRequest{
				CharacterID: 90001001,
				KillmailID:  880112,
				Note:        "resubmit",
			})
			if err == nil {
				t.Fatal("expected duplicate submit error, got nil")
			}
			if !strings.Contains(err.Error(), "该 KM 已提交过补损申请") {
				t.Fatalf("error = %v, want duplicate submit message", err)
			}
		})
	}
}

func TestGetMyKillmailsExcludesSubmittedKillmailsBeforeApplyingLimit(t *testing.T) {
	db := newSrpServiceTestDB(t)
	oldDB := global.DB
	global.DB = db
	t.Cleanup(func() { global.DB = oldDB })

	now := time.Now().UTC()

	if err := db.Create(&model.EveCharacter{
		CharacterID:   90001001,
		CharacterName: "Pilot One",
		UserID:        42,
	}).Error; err != nil {
		t.Fatalf("create character: %v", err)
	}

	killmails := []model.EveKillmailList{
		{
			KillmailID:    880003,
			KillmailHash:  "hash-3",
			KillmailTime:  now.Add(-1 * time.Hour),
			CharacterID:   90001001,
			ShipTypeID:    22436,
			SolarSystemID: 30000142,
		},
		{
			KillmailID:    880002,
			KillmailHash:  "hash-2",
			KillmailTime:  now.Add(-2 * time.Hour),
			CharacterID:   90001001,
			ShipTypeID:    22452,
			SolarSystemID: 30000143,
		},
		{
			KillmailID:    880001,
			KillmailHash:  "hash-1",
			KillmailTime:  now.Add(-3 * time.Hour),
			CharacterID:   90001001,
			ShipTypeID:    22460,
			SolarSystemID: 30000144,
		},
	}
	if err := db.Create(&killmails).Error; err != nil {
		t.Fatalf("create killmails: %v", err)
	}

	if err := db.Create(&model.SrpApplication{
		UserID:        42,
		CharacterID:   90001001,
		CharacterName: "Pilot One",
		KillmailID:    880003,
		ShipTypeID:    22436,
		KillmailTime:  now.Add(-1 * time.Hour),
		ReviewStatus:  model.SrpReviewSubmitted,
		PayoutStatus:  model.SrpPayoutNotPaid,
	}).Error; err != nil {
		t.Fatalf("create srp application: %v", err)
	}

	svc := newSrpServiceForTests()
	list, err := svc.GetMyKillmails(42, 0, KillmailListOptions{
		Limit:            2,
		ExcludeSubmitted: true,
	})
	if err != nil {
		t.Fatalf("GetMyKillmails() error = %v", err)
	}

	if len(list) != 2 {
		t.Fatalf("len(list) = %d, want 2", len(list))
	}
	if list[0].KillmailID != 880002 || list[1].KillmailID != 880001 {
		t.Fatalf("killmail order = [%d %d], want [880002 880001]", list[0].KillmailID, list[1].KillmailID)
	}
	if list[0].VictimName != "Pilot One" || list[1].VictimName != "Pilot One" {
		t.Fatalf("victim names = [%q %q], want Pilot One for both", list[0].VictimName, list[1].VictimName)
	}
}

func TestGetMyKillmailsExcludeSubmittedKeepsRejectedKillmailsVisible(t *testing.T) {
	db := newSrpServiceTestDB(t)
	oldDB := global.DB
	global.DB = db
	t.Cleanup(func() { global.DB = oldDB })

	now := time.Now().UTC()

	if err := db.Create(&model.EveCharacter{
		CharacterID:   90001001,
		CharacterName: "Pilot One",
		UserID:        42,
	}).Error; err != nil {
		t.Fatalf("create character: %v", err)
	}

	killmails := []model.EveKillmailList{
		{
			KillmailID:    880013,
			KillmailHash:  "hash-13",
			KillmailTime:  now.Add(-1 * time.Hour),
			CharacterID:   90001001,
			ShipTypeID:    22436,
			SolarSystemID: 30000142,
		},
		{
			KillmailID:    880012,
			KillmailHash:  "hash-12",
			KillmailTime:  now.Add(-2 * time.Hour),
			CharacterID:   90001001,
			ShipTypeID:    22452,
			SolarSystemID: 30000143,
		},
	}
	if err := db.Create(&killmails).Error; err != nil {
		t.Fatalf("create killmails: %v", err)
	}

	if err := db.Create(&model.SrpApplication{
		UserID:        42,
		CharacterID:   90001001,
		CharacterName: "Pilot One",
		KillmailID:    880013,
		ShipTypeID:    22436,
		KillmailTime:  now.Add(-1 * time.Hour),
		ReviewStatus:  model.SrpReviewRejected,
		PayoutStatus:  model.SrpPayoutNotPaid,
	}).Error; err != nil {
		t.Fatalf("create rejected srp application: %v", err)
	}

	if err := db.Create(&model.SrpApplication{
		UserID:        42,
		CharacterID:   90001001,
		CharacterName: "Pilot One",
		KillmailID:    880012,
		ShipTypeID:    22452,
		KillmailTime:  now.Add(-2 * time.Hour),
		ReviewStatus:  model.SrpReviewSubmitted,
		PayoutStatus:  model.SrpPayoutNotPaid,
	}).Error; err != nil {
		t.Fatalf("create submitted srp application: %v", err)
	}

	svc := newSrpServiceForTests()
	list, err := svc.GetMyKillmails(42, 0, KillmailListOptions{
		Limit:            10,
		ExcludeSubmitted: true,
	})
	if err != nil {
		t.Fatalf("GetMyKillmails() error = %v", err)
	}
	if len(list) != 1 {
		t.Fatalf("len(list) = %d, want 1", len(list))
	}
	if list[0].KillmailID != 880013 {
		t.Fatalf("killmail id = %d, want rejected killmail 880013", list[0].KillmailID)
	}
}

func TestGetFleetKillmailsExcludesSubmittedKillmailsAndKeepsNewestEligibleOrder(t *testing.T) {
	db := newSrpServiceTestDB(t)
	oldDB := global.DB
	global.DB = db
	t.Cleanup(func() { global.DB = oldDB })

	now := time.Now().UTC()
	fleetID := "fleet-apply-test"

	if err := db.Create(&model.Fleet{
		ID:              fleetID,
		Title:           "CTA Fleet",
		StartAt:         now.Add(-6 * time.Hour),
		EndAt:           now.Add(6 * time.Hour),
		Importance:      model.FleetImportanceCTA,
		FCUserID:        7,
		FCCharacterID:   90009999,
		FCCharacterName: "FC One",
		AutoSrpMode:     model.FleetAutoSrpDisabled,
	}).Error; err != nil {
		t.Fatalf("create fleet: %v", err)
	}

	if err := db.Create(&model.EveCharacter{
		CharacterID:   90002001,
		CharacterName: "Pilot Fleet",
		UserID:        7,
	}).Error; err != nil {
		t.Fatalf("create character: %v", err)
	}

	if err := db.Create(&model.FleetMember{
		FleetID:       fleetID,
		CharacterID:   90002001,
		CharacterName: "Pilot Fleet",
		UserID:        7,
	}).Error; err != nil {
		t.Fatalf("create fleet member: %v", err)
	}

	killmails := []model.EveKillmailList{
		{
			KillmailID:    990003,
			KillmailHash:  "fleet-hash-3",
			KillmailTime:  now.Add(-30 * time.Minute),
			CharacterID:   90002001,
			ShipTypeID:    22436,
			SolarSystemID: 30000142,
		},
		{
			KillmailID:    990002,
			KillmailHash:  "fleet-hash-2",
			KillmailTime:  now.Add(-90 * time.Minute),
			CharacterID:   90002001,
			ShipTypeID:    22452,
			SolarSystemID: 30000143,
		},
		{
			KillmailID:    990001,
			KillmailHash:  "fleet-hash-1",
			KillmailTime:  now.Add(-150 * time.Minute),
			CharacterID:   90002001,
			ShipTypeID:    22460,
			SolarSystemID: 30000144,
		},
	}
	if err := db.Create(&killmails).Error; err != nil {
		t.Fatalf("create killmails: %v", err)
	}

	if err := db.Create(&model.SrpApplication{
		UserID:        7,
		CharacterID:   90002001,
		CharacterName: "Pilot Fleet",
		KillmailID:    990003,
		ShipTypeID:    22436,
		KillmailTime:  now.Add(-30 * time.Minute),
		ReviewStatus:  model.SrpReviewSubmitted,
		PayoutStatus:  model.SrpPayoutNotPaid,
		FleetID:       &fleetID,
	}).Error; err != nil {
		t.Fatalf("create srp application: %v", err)
	}

	svc := newSrpServiceForTests()
	list, err := svc.GetFleetKillmails(7, fleetID, KillmailListOptions{
		Limit:            2,
		ExcludeSubmitted: true,
	})
	if err != nil {
		t.Fatalf("GetFleetKillmails() error = %v", err)
	}

	if len(list) != 2 {
		t.Fatalf("len(list) = %d, want 2", len(list))
	}
	if list[0].KillmailID != 990002 || list[1].KillmailID != 990001 {
		t.Fatalf("killmail order = [%d %d], want [990002 990001]", list[0].KillmailID, list[1].KillmailID)
	}
}

func TestListApplicationsRefreshesRecommendedAmountUsingFleetConfigFirst(t *testing.T) {
	db := newSrpServiceTestDB(t)
	oldDB := global.DB
	global.DB = db
	t.Cleanup(func() { global.DB = oldDB })

	fleetID := "fleet-manage-dynamic"
	fleetConfigID := uint(9001)
	if err := db.Create(&model.Fleet{
		ID:            fleetID,
		Title:         "Manage Dynamic Fleet",
		StartAt:       time.Date(2026, time.March, 1, 12, 0, 0, 0, time.UTC),
		EndAt:         time.Date(2026, time.March, 1, 15, 0, 0, 0, time.UTC),
		Importance:    model.FleetImportanceCTA,
		FCUserID:      7,
		FCCharacterID: 90000001,
		FleetConfigID: &fleetConfigID,
	}).Error; err != nil {
		t.Fatalf("create fleet: %v", err)
	}
	if err := db.Create(&model.FleetConfigFitting{
		FleetConfigID: fleetConfigID,
		ShipTypeID:    22436,
		SrpAmount:     25_000_000,
	}).Error; err != nil {
		t.Fatalf("create fitting: %v", err)
	}
	if err := db.Create(&model.SrpShipPrice{
		ShipTypeID: 22436,
		ShipName:   "Guardian",
		Amount:     10_000_000,
		CreatedBy:  1,
		UpdatedBy:  1,
	}).Error; err != nil {
		t.Fatalf("create ship price: %v", err)
	}

	app := &model.SrpApplication{
		UserID:            101,
		CharacterID:       90001001,
		CharacterName:     "Pilot One",
		KillmailID:        880001,
		FleetID:           &fleetID,
		ShipTypeID:        22436,
		SolarSystemID:     30000142,
		KillmailTime:      time.Date(2026, time.March, 2, 1, 0, 0, 0, time.UTC),
		RecommendedAmount: 10_000_000,
		FinalAmount:       10_000_000,
		ReviewStatus:      model.SrpReviewSubmitted,
		PayoutStatus:      model.SrpPayoutNotPaid,
	}
	if err := db.Create(app).Error; err != nil {
		t.Fatalf("create app: %v", err)
	}

	svc := newSrpServiceForTests()
	list, total, err := svc.ListApplications(1, 20, SrpApplicationFilter{Tab: string(repository.SrpTabPending)})
	if err != nil {
		t.Fatalf("ListApplications() error = %v", err)
	}
	if total != 1 || len(list) != 1 {
		t.Fatalf("unexpected list size total=%d len=%d", total, len(list))
	}
	if list[0].RecommendedAmount != 25_000_000 {
		t.Fatalf("recommended_amount = %v, want 25000000", list[0].RecommendedAmount)
	}

	var stored model.SrpApplication
	if err := db.First(&stored, app.ID).Error; err != nil {
		t.Fatalf("reload app: %v", err)
	}
	if stored.RecommendedAmount != 25_000_000 {
		t.Fatalf("stored recommended_amount = %v, want 25000000", stored.RecommendedAmount)
	}
}

func TestGetApplicationRefreshesRecommendedAmountFallsBackToPriceAndSkipsPaid(t *testing.T) {
	db := newSrpServiceTestDB(t)
	oldDB := global.DB
	global.DB = db
	t.Cleanup(func() { global.DB = oldDB })

	fleetID := "fleet-manage-fallback"
	fleetConfigID := uint(9002)
	if err := db.Create(&model.Fleet{
		ID:            fleetID,
		Title:         "Manage Fallback Fleet",
		StartAt:       time.Date(2026, time.March, 1, 12, 0, 0, 0, time.UTC),
		EndAt:         time.Date(2026, time.March, 1, 15, 0, 0, 0, time.UTC),
		Importance:    model.FleetImportanceCTA,
		FCUserID:      7,
		FCCharacterID: 90000001,
		FleetConfigID: &fleetConfigID,
	}).Error; err != nil {
		t.Fatalf("create fleet: %v", err)
	}
	if err := db.Create(&model.SrpShipPrice{
		ShipTypeID: 22452,
		ShipName:   "Basilisk",
		Amount:     12_000_000,
		CreatedBy:  1,
		UpdatedBy:  1,
	}).Error; err != nil {
		t.Fatalf("create ship price: %v", err)
	}

	submitted := &model.SrpApplication{
		UserID:            101,
		CharacterID:       90001002,
		CharacterName:     "Pilot Two",
		KillmailID:        880002,
		FleetID:           &fleetID,
		ShipTypeID:        22452,
		SolarSystemID:     30000142,
		KillmailTime:      time.Date(2026, time.March, 2, 1, 0, 0, 0, time.UTC),
		RecommendedAmount: 1,
		FinalAmount:       1,
		ReviewStatus:      model.SrpReviewSubmitted,
		PayoutStatus:      model.SrpPayoutNotPaid,
	}
	if err := db.Create(submitted).Error; err != nil {
		t.Fatalf("create submitted app: %v", err)
	}

	paid := &model.SrpApplication{
		UserID:            102,
		CharacterID:       90001003,
		CharacterName:     "Pilot Three",
		ShipTypeID:        22452,
		KillmailID:        880003,
		SolarSystemID:     30000142,
		KillmailTime:      time.Date(2026, time.March, 2, 1, 0, 0, 0, time.UTC),
		RecommendedAmount: 3_000_000,
		FinalAmount:       3_000_000,
		ReviewStatus:      model.SrpReviewApproved,
		PayoutStatus:      model.SrpPayoutPaid,
	}
	if err := db.Create(paid).Error; err != nil {
		t.Fatalf("create paid app: %v", err)
	}

	svc := newSrpServiceForTests()
	gotSubmitted, err := svc.GetApplication(submitted.ID)
	if err != nil {
		t.Fatalf("GetApplication(submitted) error = %v", err)
	}
	if gotSubmitted.RecommendedAmount != 12_000_000 {
		t.Fatalf("submitted recommended_amount = %v, want 12000000", gotSubmitted.RecommendedAmount)
	}

	gotPaid, err := svc.GetApplication(paid.ID)
	if err != nil {
		t.Fatalf("GetApplication(paid) error = %v", err)
	}
	if gotPaid.RecommendedAmount != 3_000_000 {
		t.Fatalf("paid recommended_amount = %v, want unchanged 3000000", gotPaid.RecommendedAmount)
	}
}

func newSrpServiceTestDB(t *testing.T) *gorm.DB {
	t.Helper()

	dsn := fmt.Sprintf("file:srp_service_test_%d?mode=memory&cache=shared", time.Now().UnixNano())
	db, err := gorm.Open(sqlite.Open(dsn), &gorm.Config{})
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	if err := db.AutoMigrate(
		&model.SystemConfig{},
		&model.User{},
		&model.EveCharacter{},
		&model.EveCharacterKillmail{},
		&model.EveKillmailList{},
		&model.FleetMember{},
		&model.SystemWallet{},
		&model.WalletTransaction{},
		&model.SrpShipPrice{},
		&model.SrpApplication{},
		&model.Fleet{},
		&model.FleetConfigFitting{},
		&model.FleetConfigFittingItem{},
		&model.FleetConfigFittingItemReplacement{},
		&model.AuditEvent{},
	); err != nil {
		t.Fatalf("auto migrate: %v", err)
	}
	seedWalletCapabilityEnabledUserForTests(t, db, 42, 90000042, 1001)
	seedWalletCapabilityEnabledUserForTests(t, db, 77, 90000077, 1001)
	seedWalletCapabilityEnabledUserForTests(t, db, 101, 90000101, 1001)
	seedWalletCapabilityEnabledUserForTests(t, db, 201, 91002001, 1001)
	seedWalletCapabilityEnabledUserForTests(t, db, 202, 91002002, 1001)
	setWalletCapabilityPolicyForTests(t, db, 1001, true)
	return db
}

func newSrpServiceForTests() *SrpService {
	return &SrpService{
		repo:      repository.NewSrpRepository(),
		fleetRepo: repository.NewFleetRepository(),
		charRepo:  repository.NewEveCharacterRepository(),
		kmRepo:    repository.NewKillmailRepository(),
		userRepo:  repository.NewUserRepository(),
		sdeRepo:   repository.NewSdeRepository(),
		walletSvc: NewSysWalletService(),
		auditSvc:  NewAuditService(),
	}
}

func withSrpCreditRateForTests(t *testing.T, iskPerCredit int64) {
	t.Helper()
	previous := global.Config
	rate := iskPerCredit
	global.Config = &config.Config{Currency: config.CurrencyConfig{IskPerCredit: &rate}}
	t.Cleanup(func() { global.Config = previous })
}

func TestReviewApplicationWritesApprovalAuditEvent(t *testing.T) {
	db := newSrpServiceTestDB(t)
	previous := global.DB
	global.DB = db
	t.Cleanup(func() { global.DB = previous })

	app := &model.SrpApplication{
		UserID:            42,
		CharacterID:       90000001,
		CharacterName:     "Pilot One",
		KillmailID:        990001,
		ShipTypeID:        123,
		ShipName:          "Navy Omen",
		SolarSystemID:     30000142,
		SolarSystemName:   "Jita",
		KillmailTime:      time.Now().Add(-1 * time.Hour),
		RecommendedAmount: 100,
		FinalAmount:       100,
		ReviewStatus:      model.SrpReviewSubmitted,
		PayoutStatus:      model.SrpPayoutNotPaid,
	}
	if err := db.Create(app).Error; err != nil {
		t.Fatalf("create srp application: %v", err)
	}

	svc := newSrpServiceForTests()
	if _, err := svc.ReviewApplication(77, []string{model.RoleSRP}, app.ID, &ReviewApplicationRequest{
		Action:      "approve",
		FinalAmount: 120,
		ReviewNote:  "ok",
	}); err != nil {
		t.Fatalf("ReviewApplication() error = %v", err)
	}

	var events []model.AuditEvent
	if err := db.Where("resource_type = ? AND resource_id = ?", "srp_application", fmt.Sprintf("%d", app.ID)).
		Find(&events).Error; err != nil {
		t.Fatalf("load audit events: %v", err)
	}
	found := false
	for _, event := range events {
		if event.Category == "approval" && event.Action == "srp_application_approve" && event.Result == model.AuditResultSuccess {
			found = true
			break
		}
	}
	if !found {
		t.Fatalf("expected srp_application_approve approval audit event, got %+v", events)
	}
}

func strPtr(value string) *string {
	return &value
}

func srpInt64Ptr(value int64) *int64 {
	return &value
}

func uintPtr(value uint) *uint {
	return &value
}
