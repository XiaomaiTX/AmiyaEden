package service

import (
	"amiya-eden/global"
	"amiya-eden/internal/model"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
)

func setupMumbleIdentityTest(t *testing.T) *MumbleIdentityService {
	t.Helper()
	db, err := gorm.Open(sqlite.Open("file:mumble_identity_"+t.Name()+"?mode=memory&cache=shared"), &gorm.Config{})
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	if err := db.AutoMigrate(&model.User{}, &model.EveCharacter{}, &model.UserRole{}, &model.MumbleIdentity{}, &model.AuditEvent{}, &model.SystemConfig{}, &model.EveEntityTickerCache{}); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	global.DB = db
	user := model.User{BaseModel: model.BaseModel{ID: 42}, Nickname: "Doctor", Status: 1, Role: model.RoleUser, PrimaryCharacterID: 900001}
	char := model.EveCharacter{CharacterID: 900001, CharacterName: "Primary Pilot", UserID: 42}
	if err := db.Create(&user).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&char).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&model.UserRole{UserID: 42, RoleCode: model.RoleUser}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&model.UserRole{UserID: 42, RoleCode: model.RoleFC}).Error; err != nil {
		t.Fatal(err)
	}
	return NewMumbleIdentityService()
}

func TestMumbleIdentityServiceFormatsDisplayNameFromTemplate(t *testing.T) {
	svc := setupMumbleIdentityTest(t)
	allianceID := int64(99000006)
	if err := global.DB.Model(&model.EveCharacter{}).Where("character_id = ?", 900001).Updates(map[string]any{"corporation_id": 98000001, "alliance_id": allianceID}).Error; err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	if err := global.DB.Create(&[]model.EveEntityTickerCache{
		{EntityID: 98000001, EntityType: model.EntityTickerTypeCorporation, Ticker: "FUXI", LastResolvedAt: now, ExpiresAt: now.Add(time.Hour)},
		{EntityID: allianceID, EntityType: model.EntityTickerTypeAlliance, Ticker: "FRT", LastResolvedAt: now, ExpiresAt: now.Add(time.Hour)},
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := global.DB.Create(&model.SystemConfig{Key: model.SysConfigMumbleDisplayNameTemplate, Value: "{alliance_ticker}-{corporation_ticker}-{nickname}/{character_name}"}).Error; err != nil {
		t.Fatal(err)
	}
	_, password, err := svc.CreateCredential(42)
	if err != nil {
		t.Fatal(err)
	}
	claims, err := svc.Authenticate("Primary Pilot", password)
	if err != nil || claims.Name != "FRT-FUXI-Doctor/Primary Pilot" {
		t.Fatalf("template display name = %q, err=%v", claims.Name, err)
	}
}

func TestMumbleIdentityServiceUsesCharacterNameUntilTickerSnapshotsExist(t *testing.T) {
	svc := setupMumbleIdentityTest(t)
	allianceID := int64(99000006)
	if err := global.DB.Model(&model.EveCharacter{}).Where("character_id = ?", 900001).Updates(map[string]any{"corporation_id": 98000001, "alliance_id": allianceID}).Error; err != nil {
		t.Fatal(err)
	}
	if err := global.DB.Create(&model.SystemConfig{Key: model.SysConfigMumbleDisplayNameTemplate, Value: "{alliance_ticker}-{corporation_ticker}-{nickname}/{character_name}"}).Error; err != nil {
		t.Fatal(err)
	}
	_, password, err := svc.CreateCredential(42)
	if err != nil {
		t.Fatal(err)
	}
	claims, err := svc.Authenticate("Primary Pilot", password)
	if err != nil || claims.Name != "Primary Pilot" {
		t.Fatalf("missing ticker snapshots must retain login with character name: claims=%+v err=%v", claims, err)
	}
}

func TestMumbleIdentityServiceCredentialAndEntitlement(t *testing.T) {
	svc := setupMumbleIdentityTest(t)
	status, password, err := svc.CreateCredential(42)
	if err != nil || password == "" {
		t.Fatalf("create credential: status=%+v err=%v", status, err)
	}

	claims, err := svc.Authenticate("Primary Pilot", password)
	if err != nil || !claims.Eligible || claims.Name != "Primary Pilot" || claims.StableUserID == 0 || claims.StableUserID == 42 {
		t.Fatalf("authenticate: claims=%+v err=%v", claims, err)
	}
	if !containsMumbleGroup(claims.Groups, "ae_role_fc") || !containsMumbleGroup(claims.Groups, "ae_role_user") {
		t.Fatalf("missing multi-role claims: %v", claims.Groups)
	}
	if !containsMumbleGroup(claims.Groups, "ae_authenticated") {
		t.Fatalf("missing authenticated group: %v", claims.Groups)
	}
	for _, group := range claims.Groups {
		if strings.HasPrefix(group, "fuxi_") {
			t.Fatalf("legacy fuxi_* group must never be emitted: %v", claims.Groups)
		}
	}
	if _, err := svc.Authenticate("Primary Pilot", "wrong"); err == nil {
		t.Fatal("wrong password must deny")
	}
	if _, err := svc.Authenticate("SuperUser", password); err == nil {
		t.Fatal("SuperUser must never be externally claimed")
	}

	beforeID := claims.StableUserID
	_, nextPassword, err := svc.RotateCredential(42)
	if err != nil {
		t.Fatalf("rotate: %v", err)
	}
	if _, err := svc.Authenticate("Primary Pilot", password); err == nil {
		t.Fatal("rotated password must immediately stop working")
	}
	claims, err = svc.Authenticate("Primary Pilot", nextPassword)
	if err != nil || claims.StableUserID != beforeID {
		t.Fatalf("rotation changed stable id or denied: %+v %v", claims, err)
	}

	if err := global.DB.Model(&model.User{}).Where("id = 42").Update("status", 0).Error; err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Authenticate("Primary Pilot", nextPassword); err == nil {
		t.Fatal("disabled user must deny")
	}
	if err := global.DB.Model(&model.User{}).Where("id = 42").Update("status", 1).Error; err != nil {
		t.Fatal(err)
	}
	if err := global.DB.Where("user_id = ?", 42).Delete(&model.UserRole{}).Error; err != nil {
		t.Fatal(err)
	}
	if err := global.DB.Create(&model.UserRole{UserID: 42, RoleCode: model.RoleGuest}).Error; err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Authenticate("Primary Pilot", nextPassword); err == nil {
		t.Fatal("guest user must deny")
	}
}

func TestMumbleIdentityServicePrimaryCharacterAndRevoke(t *testing.T) {
	svc := setupMumbleIdentityTest(t)
	_, password, err := svc.CreateCredential(42)
	if err != nil {
		t.Fatal(err)
	}
	before, err := svc.Authenticate("Primary Pilot", password)
	if err != nil || !before.Eligible || before.StableUserID == 0 {
		t.Fatalf("authenticate before primary change: claims=%+v err=%v", before, err)
	}
	newChar := model.EveCharacter{CharacterID: 900002, CharacterName: "New Primary", UserID: 42}
	if err := global.DB.Create(&newChar).Error; err != nil {
		t.Fatal(err)
	}
	if err := global.DB.Model(&model.User{}).Where("id = 42").Update("primary_character_id", 900002).Error; err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Authenticate("Primary Pilot", password); err == nil {
		t.Fatal("old primary name must deny")
	}
	claims, err := svc.Authenticate("New Primary", password)
	if err != nil || claims.StableUserID != before.StableUserID {
		t.Fatalf("primary change must retain identity: %+v %v", claims, err)
	}
	if err := global.DB.Model(&model.User{}).Where("id = 42").Update("primary_character_id", 0).Error; err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Authenticate("New Primary", password); err == nil {
		t.Fatal("user without primary character must deny")
	}
	if err := global.DB.Model(&model.User{}).Where("id = 42").Update("primary_character_id", 900002).Error; err != nil {
		t.Fatal(err)
	}
	if err := svc.RevokeCredential(42); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Authenticate("New Primary", password); err == nil {
		t.Fatal("revoked credential must deny")
	}
}

func TestMumbleIdentityServiceCredentialStatusConnectionInfo(t *testing.T) {
	t.Run("configured", func(t *testing.T) {
		svc := setupMumbleIdentityTest(t)
		raw := `[{"name":"香港-1","description":"香港节点","address":"hk.mumble.example.com","port":64738},{"name":"法兰克福","description":"","address":"fra.mumble.example.com","port":64739}]`
		if err := global.DB.Create(&model.SystemConfig{Key: model.SysConfigMumblePublicNodes, Value: raw}).Error; err != nil {
			t.Fatal(err)
		}
		want := []MumblePublicNode{
			{Name: "香港-1", Description: "香港节点", Address: "hk.mumble.example.com", Port: 64738},
			{Name: "法兰克福", Address: "fra.mumble.example.com", Port: 64739},
		}
		status, err := svc.GetCredentialStatus(42)
		if err != nil || status.Created || status.Enabled {
			t.Fatalf("status before create: %+v err=%v", status, err)
		}
		if !reflect.DeepEqual(status.Servers, want) {
			t.Fatalf("connection info missing before create: %+v", status)
		}
		created, password, err := svc.CreateCredential(42)
		if err != nil || password == "" || !created.Created || !created.Enabled {
			t.Fatalf("create credential: %+v err=%v", created, err)
		}
		if !reflect.DeepEqual(created.Servers, want) {
			t.Fatalf("connection info missing after create: %+v", created)
		}
	})
	t.Run("unconfigured", func(t *testing.T) {
		svc := setupMumbleIdentityTest(t)
		status, err := svc.GetCredentialStatus(42)
		if err != nil {
			t.Fatal(err)
		}
		if len(status.Servers) != 0 {
			t.Fatalf("unconfigured connection info must stay empty: %+v", status)
		}
	})
}

func containsMumbleGroup(groups []string, want string) bool {
	for _, group := range groups {
		if group == want {
			return true
		}
	}
	return false
}
