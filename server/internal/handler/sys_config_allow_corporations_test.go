package handler

import (
	"amiya-eden/config"
	"amiya-eden/global"
	"amiya-eden/internal/model"
	"amiya-eden/pkg/response"
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"go.uber.org/zap"
	"gorm.io/gorm"
)

func isolateOrganizationIdentity(t *testing.T) {
	t.Helper()
	previous, _ := global.OrganizationIdentity()
	t.Cleanup(func() {
		identity, _ := previous.(*global.InstallationIdentity)
		_ = global.SetOrganizationIdentity(identity)
	})
	_ = global.SetOrganizationIdentity(nil)
}

func synthIdentity(t *testing.T, corpID int64, slug string) {
	t.Helper()
	isolateOrganizationIdentity(t)
	identity, err := global.NewInstallationIdentity(&config.Config{Organization: &config.OrganizationConfig{
		Slug: slug, PrimaryCorporationID: corpID, DisplayName: slug,
	}})
	if err != nil {
		t.Fatal(err)
	}
	if err := global.SetOrganizationIdentity(identity); err != nil {
		t.Fatal(err)
	}
}

const (
	allowCorpPrimaryA = int64(912300001)
	allowCorpPrimaryB = int64(912300002)
	allowCorpAllowed  = int64(98000001)
	allowCorpFromStub = int64(66000001)
)

func seedAllowCorporationsConfig(t *testing.T, db *gorm.DB, value string) {
	t.Helper()

	if err := db.Where("key = ?", model.SysConfigAllowCorporations).Delete(&model.SystemConfig{}).Error; err != nil {
		t.Fatalf("clear allow corporations config: %v", err)
	}
	if value == "" {
		return
	}
	if err := db.Create(&model.SystemConfig{
		Key:   model.SysConfigAllowCorporations,
		Value: value,
		Desc:  "test",
	}).Error; err != nil {
		t.Fatalf("create allow corporations config: %v", err)
	}
}

func allowCorporationsIsolation(t *testing.T, db *gorm.DB) {
	t.Helper()

	isolateOrganizationIdentity(t)

	oldDB := global.DB
	oldConfig := global.Config
	oldRedis := global.Redis
	oldLogger := global.Logger
	global.DB = db
	global.Config = &config.Config{}
	config.ApplyDefaults(global.Config)
	global.Redis = nil
	global.Logger = zap.NewNop()
	t.Cleanup(func() {
		global.DB = oldDB
		global.Config = oldConfig
		global.Redis = oldRedis
		global.Logger = oldLogger
	})
}

func stubESINames(t *testing.T, body string, status int) string {
	t.Helper()

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if status != 0 {
			w.WriteHeader(status)
			return
		}
		if r.URL.Path != "/universe/names" {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(body))
	}))
	t.Cleanup(server.Close)
	global.Config.EveSSO.ESIAPIPrefix = ""
	return server.URL
}

type allowCorporationsPayload struct {
	Code int    `json:"code"`
	Msg  string `json:"msg"`
	Data struct {
		AllowCorporations []int64 `json:"allow_corporations"`
		Corporations      []struct {
			CorporationID   int64  `json:"corporation_id"`
			CorporationName string `json:"corporation_name"`
		} `json:"corporations"`
	} `json:"data"`
}

func callGetAllowCorporations(t *testing.T) (allowCorporationsPayload, string) {
	t.Helper()

	recorder := httptest.NewRecorder()
	ctx, _ := newJSONContext(http.MethodGet, "/api/v1/system/basic-config/allow-corporations", nil, recorder)

	newMigratedOperationAdapter(migratedOperations{SysConfigHandler: NewSysConfigHandler()}).GetAllowCorporations(ctx)

	var payload allowCorporationsPayload
	body := recorder.Body.String()
	if err := json.Unmarshal([]byte(body), &payload); err != nil {
		t.Fatalf("unmarshal response %q: %v", body, err)
	}
	return payload, body
}

func TestGetAllowCorporationsFallsBackToIDWhenNameLookupFails(t *testing.T) {
	db := newSysConfigHandlerTestDB(t)
	allowCorporationsIsolation(t, db)

	global.Config.EveSSO.ESIBaseURL = stubESINames(t, "", http.StatusInternalServerError)
	seedAllowCorporationsConfig(t, db, fmt.Sprintf("[%d]", allowCorpAllowed))
	synthIdentity(t, allowCorpPrimaryA, "synth-alpha")

	payload, body := callGetAllowCorporations(t)
	if payload.Code != response.CodeOK {
		t.Fatalf("code = %d msg = %q, want %d（body=%s）", payload.Code, payload.Msg, response.CodeOK, body)
	}
	if len(payload.Data.AllowCorporations) != 2 {
		t.Fatalf("allow_corporations = %v, want 注入主军团 + 配置项", payload.Data.AllowCorporations)
	}
	if len(payload.Data.Corporations) != len(payload.Data.AllowCorporations) {
		t.Fatalf("corporations 与 allow_corporations 长度不一致: %+v", payload.Data.Corporations)
	}
	for i, display := range payload.Data.Corporations {
		if display.CorporationID != payload.Data.AllowCorporations[i] {
			t.Fatalf("名称缺失时 corporations[%d] 仍须与 ID 列表同源: %+v vs %v", i, payload.Data.Corporations, payload.Data.AllowCorporations)
		}
		if display.CorporationName != "" {
			t.Fatalf("corporation_name = %q, want empty", display.CorporationName)
		}
	}
}

func newJSONContext(method, target string, body []byte, recorder *httptest.ResponseRecorder) (*gin.Context, *httptest.ResponseRecorder) {
	if recorder == nil {
		recorder = httptest.NewRecorder()
	}
	gin.SetMode(gin.TestMode)
	ctx, _ := gin.CreateTestContext(recorder)
	var reqBodyReader *bytes.Reader
	if body == nil {
		reqBodyReader = bytes.NewReader([]byte{})
	} else {
		reqBodyReader = bytes.NewReader(body)
	}
	ctx.Request = httptest.NewRequest(method, target, reqBodyReader)
	ctx.Request.Header.Set("Content-Type", "application/json")
	return ctx, recorder
}
