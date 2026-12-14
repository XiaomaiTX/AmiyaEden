package esi

import (
	"amiya-eden/config"
	"amiya-eden/global"
	"amiya-eden/internal/model"
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/glebarez/sqlite"
	"go.uber.org/zap"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

func TestCorpRolesSnapshotProvenanceAndFailedSync(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(fmt.Sprintf("file:corp_roles_%d?mode=memory&cache=shared", time.Now().UnixNano())), &gorm.Config{Logger: logger.Default.LogMode(logger.Silent)})
	if err != nil {
		t.Fatal(err)
	}
	if err := db.AutoMigrate(&model.EveCharacter{}, &model.EveCharacterCorpRole{}, &model.SystemConfig{}, &model.AdmissionApplication{}); err != nil {
		t.Fatal(err)
	}
	oldDB, oldLogger, oldHook := global.DB, global.Logger, OnCorporationAuthorityChanged
	oldConfig := global.Config
	oldIdentity, _ := global.OrganizationIdentity()
	global.DB = db
	global.SetLogger(zap.NewNop())
	t.Cleanup(func() {
		global.DB = oldDB
		global.SetLogger(oldLogger)
		OnCorporationAuthorityChanged = oldHook
		global.Config = oldConfig
		previous, _ := oldIdentity.(*global.InstallationIdentity)
		_ = global.SetOrganizationIdentity(previous)
	})
	const primaryCorp, targetCorp int64 = 98000001, 98000003
	if err := global.SetOrganizationIdentity(mustSynthIdentity(t, primaryCorp)); err != nil {
		t.Fatal(err)
	}
	global.Config = &config.Config{Organization: &config.OrganizationConfig{
		Slug: "corp-roles-test", PrimaryCorporationID: primaryCorp, DisplayName: "Synthetic Org",
		AdmissionTargets: []config.AdmissionTargetConfig{{CorporationID: targetCorp, DisplayName: "Synthetic Target"}},
	}}
	character := model.EveCharacter{CharacterID: 9001, CharacterName: "Recruiter", UserID: 1, CorporationID: primaryCorp}
	if err := db.Create(&character).Error; err != nil {
		t.Fatal(err)
	}
	status, changed := http.StatusOK, 0
	OnCorporationAuthorityChanged = func(_ context.Context, ids []int64) { changed += len(ids) }
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(status)
		_, _ = w.Write([]byte(`{"roles":["Personnel_Manager"],"roles_at_hq":["Director"]}`))
	}))
	defer server.Close()
	task := &CorpRolesTask{}
	ctx := &TaskContext{CharacterID: character.CharacterID, Client: NewClientWithConfig(server.URL, "")}
	if err := task.Execute(ctx); err != nil {
		t.Fatal(err)
	}
	status = http.StatusForbidden
	if err := task.Execute(ctx); err == nil {
		t.Fatal("failed ESI request reported success")
	}
	var roles []model.EveCharacterCorpRole
	if err := db.Find(&roles).Error; err != nil {
		t.Fatal(err)
	}
	if changed != 1 || len(roles) != 2 {
		t.Fatalf("failed sync changed authority: hooks=%d roles=%+v", changed, roles)
	}
	for _, role := range roles {
		if role.CorporationID != primaryCorp {
			t.Fatalf("wrong source: %+v", role)
		}
	}
	interval := task.Interval()
	if interval.Active != 24*time.Hour || interval.Inactive != 24*time.Hour {
		t.Fatal("role sync cadence changed")
	}
	// The configured recruitment target need not be in the member allowlist.
	if err := db.Model(&character).Update("corporation_id", targetCorp).Error; err != nil {
		t.Fatal(err)
	}
	status = http.StatusOK
	if err := task.Execute(ctx); err != nil {
		t.Fatal(err)
	}
	if err := db.Find(&roles).Error; err != nil {
		t.Fatal(err)
	}
	if len(roles) != 2 || roles[0].CorporationID != targetCorp || roles[1].CorporationID != targetCorp {
		t.Fatalf("target authority snapshot missing: %+v", roles)
	}
}

func mustSynthIdentity(t *testing.T, primaryCorp int64) *global.InstallationIdentity {
	t.Helper()
	identity, err := global.NewInstallationIdentity(&config.Config{Organization: &config.OrganizationConfig{
		Slug:                 "corp-roles-test",
		PrimaryCorporationID: primaryCorp,
		DisplayName:          "Synthetic Org",
	}})
	if err != nil {
		t.Fatal(err)
	}
	return identity
}
