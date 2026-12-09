package service

import (
	"amiya-eden/internal/model"
	"amiya-eden/internal/repository"
	"amiya-eden/internal/utils"
	"errors"
	"testing"

	"gorm.io/gorm"
)

func setAdmissionEligibilityAllowlist(t *testing.T, corporations []int64) {
	t.Helper()
	if err := repository.NewSysConfigRepository().SetInt64Slice(model.SysConfigAllowCorporations, corporations, "test"); err != nil {
		t.Fatal(err)
	}
	utils.InvalidateAllowCorporationsCache()
}

func TestAdmissionEligibilityRequiresFuxiOrFMACharacter(t *testing.T) {
	for _, tc := range []struct {
		name       string
		role       string
		memberCorp int64
	}{
		{"other_allowed_corporation", model.RoleUser, 0},
		{"guest", model.RoleGuest, 0},
		{"admin_without_member", model.RoleAdmin, 0},
		{"super_admin_without_member", model.RoleSuperAdmin, 0},
		{"bound_fuxi_alternate", model.RoleUser, model.SystemCorporationID},
		{"bound_fma_alternate_not_in_allowlist", model.RoleGuest, model.AdmissionFMACorporationID},
	} {
		t.Run(tc.name, func(t *testing.T) {
			db := admissionApplicationDB(t, false)
			applicant := seedAdmissionUser(t, db, 1, 1001, tc.role)
			// Website access may include other corporations and omit FMA.
			setAdmissionEligibilityAllowlist(t, []int64{1001})
			if tc.memberCorp == model.AdmissionFMACorporationID {
				setAdmissionEligibilityAllowlist(t, []int64{1002})
			}
			if tc.memberCorp != 0 {
				if err := db.Create(&model.EveCharacter{CharacterID: 9991, UserID: 1, CorporationID: tc.memberCorp, CharacterName: "Member alternate"}).Error; err != nil {
					t.Fatal(err)
				}
			}
			svc := NewAdmissionService()
			context, err := svc.Context(1)
			if err != nil {
				t.Fatal(err)
			}
			member := tc.memberCorp != 0
			if context.IsMember != member || context.CanCreateAlt != member || context.CanCreateNewMember == member {
				t.Fatalf("wrong eligibility: %+v", context)
			}
			input := AdmissionWriteInput{Kind: model.AdmissionKindAlt, TargetCorporationID: model.SystemCorporationID, CharacterIDs: []int64{applicant.CharacterID}}
			_, err = svc.Create(1, input, nil)
			if member {
				if err != nil {
					t.Fatalf("bound FUXI/FMA character must allow alt application: %v", err)
				}
				return
			}
			if !errors.Is(err, ErrAdmissionDenied) {
				t.Fatalf("outsider alt application accepted: %v", err)
			}
			for _, table := range []any{&model.AdmissionApplication{}, &model.AdmissionCharacterClaim{}, &model.AdmissionProcessingEvent{}, &model.AuditEvent{}} {
				var count int64
				if err := db.Model(table).Count(&count).Error; err != nil || count != 0 {
					t.Fatalf("denied application wrote %T: count=%d err=%v", table, count, err)
				}
			}
			if _, err := svc.Create(1, newAdmissionInput(applicant.CharacterID), admissionImages(t)); err != nil {
				t.Fatalf("outsider must retain new-member application: %v", err)
			}
		})
	}
}

func TestAdmissionAltEditAndResubmitRecheckMembership(t *testing.T) {
	for _, resubmit := range []bool{false, true} {
		name := "edit"
		if resubmit {
			name = "resubmit"
		}
		t.Run(name, func(t *testing.T) {
			db := admissionApplicationDB(t, false)
			applicant := seedAdmissionUser(t, db, 1, 1001, model.RoleUser)
			seedAdmissionUser(t, db, 2, 1001, model.RoleAdmin)
			member := model.EveCharacter{CharacterID: 9991, UserID: 1, CorporationID: model.AdmissionFMACorporationID, CharacterName: "Member"}
			if err := db.Create(&member).Error; err != nil {
				t.Fatal(err)
			}
			svc := NewAdmissionService()
			input := AdmissionWriteInput{Kind: model.AdmissionKindAlt, TargetCorporationID: model.SystemCorporationID, CharacterIDs: []int64{applicant.CharacterID}, Note: "Original"}
			app, err := svc.Create(1, input, nil)
			if err != nil {
				t.Fatal(err)
			}
			if resubmit {
				app, err = svc.Process(2, app.ID, app.Version, false, "Correct details")
				if err != nil {
					t.Fatal(err)
				}
			}
			// An FMA character leaving for another website-allowed corporation
			// must remove alt eligibility, regardless of the account's user role.
			if err := db.Model(&member).Update("corporation_id", 1001).Error; err != nil {
				t.Fatal(err)
			}
			setAdmissionEligibilityAllowlist(t, []int64{1001})
			input.ExpectedVersion = app.Version
			input.Note = "Changed"
			if _, err := svc.Edit(1, app.ID, input, nil, resubmit); !errors.Is(err, ErrAdmissionDenied) {
				t.Fatalf("membership loss did not deny %s: %v", name, err)
			}
			stored, err := svc.repo.GetByID(db, app.ID, false)
			if err != nil || stored.Note != "Original" || stored.Version != app.Version || stored.Status != app.Status {
				t.Fatalf("denied edit changed application: %+v %v", stored, err)
			}
			if _, err := svc.Detail(1, app.ID); err != nil {
				t.Fatalf("membership loss removed history access: %v", err)
			}
		})
	}
}

func TestAdmissionMembershipIgnoresOtherUsersAndUnboundOrDeletedCharacters(t *testing.T) {
	db := admissionApplicationDB(t, false)
	seedAdmissionUser(t, db, 1, 1001, model.RoleUser)
	seedAdmissionUser(t, db, 2, model.SystemCorporationID, model.RoleUser)
	for _, character := range []model.EveCharacter{
		{CharacterID: 9991, UserID: 0, CorporationID: model.SystemCorporationID},
		{BaseModel: model.BaseModel{DeletedAt: gorm.DeletedAt{Valid: true}}, CharacterID: 9992, UserID: 1, CorporationID: model.AdmissionFMACorporationID},
	} {
		if err := db.Create(&character).Error; err != nil {
			t.Fatal(err)
		}
	}
	context, err := NewAdmissionService().Context(1)
	if err != nil || context.IsMember || context.CanCreateAlt || !context.CanCreateNewMember {
		t.Fatalf("unrelated or deleted character grants membership: %+v %v", context, err)
	}
}
