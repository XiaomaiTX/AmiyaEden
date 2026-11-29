package router

import (
	"amiya-eden/global"
	"amiya-eden/internal/model"
	"amiya-eden/internal/service"
	"amiya-eden/internal/testutil"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/alicebob/miniredis/v2"
	"github.com/redis/go-redis/v9"
	"gorm.io/gorm"
)

const fleetQQFixtureAppID = "4321"

type fleetQQRecordingTransport func(*http.Request) (*http.Response, error)

func (f fleetQQRecordingTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestFleetCreateQQHTTPContract(t *testing.T) {
	for _, tc := range []struct {
		name                        string
		optIn, enabled, group, full bool
		status                      int
		msg                         string
		fleets, queued, webhooks    int64
	}{
		{name: "omitting QQ keeps Webhook independent", enabled: true, group: true, status: 200, fleets: 1, webhooks: 1},
		{name: "explicit opt-in returns a durable queued receipt", optIn: true, enabled: true, group: true, status: 200, fleets: 1, queued: 1, webhooks: 1},
		{name: "no eligible targets rolls back", optIn: true, enabled: true, status: 409, msg: "no_targets"},
		{name: "capacity rejection rolls back", optIn: true, enabled: true, group: true, full: true, status: 429, msg: "queue_full"},
		{name: "disabled delivery rolls back", optIn: true, group: true, status: 503, msg: "disabled"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			r, _, _, _, token := newFuxiHallManageRouteTestRouter(t)
			db := global.DB
			webhooks := setupFleetQQContract(t, db, tc.enabled, tc.group)
			var queuedBefore int64
			if tc.full {
				// Fill the documented total per-group cap, including reserved priority capacity.
				const groupCapacity = 100
				now := time.Now()
				pending := make([]model.QQOfficialTask, groupCapacity)
				for i := range pending {
					id := fmt.Sprintf("existing-%d", i)
					pending[i] = model.QQOfficialTask{ID: id, IntentID: id, AppID: fleetQQFixtureAppID, GroupID: "fleet-qq-group", Kind: "message", Source: "fleet", Status: "queued", NextRunAt: now, ExpiresAt: now.Add(time.Hour)}
				}
				if err := db.Create(&pending).Error; err != nil {
					t.Fatal(err)
				}
				queuedBefore = groupCapacity
			}
			w := createFleetWithQQ(t, r, token, tc.optIn)
			var body struct {
				Code int    `json:"code"`
				Msg  string `json:"msg"`
				Data struct {
					ID           string `json:"id"`
					Notification *struct {
						Status    string `json:"status"`
						TaskCount int64  `json:"task_count"`
					} `json:"qq_notification"`
				} `json:"data"`
			}
			if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
				t.Fatalf("decode response %d: %v", w.Code, err)
			}
			if w.Code != tc.status || body.Code != tc.status || (tc.msg != "" && body.Msg != tc.msg) {
				t.Errorf("HTTP %d, body %s; want %d/%s", w.Code, w.Body, tc.status, tc.msg)
			}
			if tc.queued == 0 && body.Data.Notification != nil {
				t.Errorf("unexpected QQ receipt: %+v", body.Data.Notification)
			}
			if tc.queued > 0 && (body.Data.Notification == nil || body.Data.Notification.Status != "queued" || body.Data.Notification.TaskCount != tc.queued) {
				t.Errorf("QQ receipt = %+v, want %d queued", body.Data.Notification, tc.queued)
			}
			assertFleetQQCounts(t, db, tc.fleets, tc.queued, queuedBefore+tc.queued)
			if tc.queued > 0 {
				var row model.QQOfficialTask
				if body.Data.ID == "" {
					t.Fatal("success response lacks a fleet ID")
				}
				if err := db.First(&row, "reference = ?", body.Data.ID).Error; err != nil || row.Status != "queued" || row.Source != "fleet" || row.GroupID != "fleet-qq-group" {
					t.Fatalf("fleet task = %+v (%v)", row, err)
				}
			}
			if *webhooks != tc.webhooks {
				t.Errorf("outbound Webhook requests = %d, want %d", *webhooks, tc.webhooks)
			}
		})
	}
}

func TestFleetCreateQQTaskInsertFailureRollsBackPostgres(t *testing.T) {
	db := testutil.PostgresFromEnv(t, "QQ_TEST_POSTGRES_DSN", "qq_official_test")
	r, _, _, _, token := newFuxiHallManageRouteTestRouter(t)
	global.DB = db
	if err := db.AutoMigrate(&model.User{}, &model.UserRole{}); err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&model.User{BaseModel: model.BaseModel{ID: 4}, DiscordID: "fleet-qq-route", Status: 1}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&model.UserRole{UserID: 4, RoleCode: model.RoleSuperAdmin}).Error; err != nil {
		t.Fatal(err)
	}
	webhooks := setupFleetQQContract(t, db, true, true)
	// Inject failure at the storage boundary, not inside the business logic.
	injected := false
	if err := db.Callback().Create().Before("gorm:create").Register("fleet_qq_test_fail_task", func(tx *gorm.DB) {
		if tx.Statement.Table == "qq_official_task" {
			injected = true
			_ = tx.AddError(errors.New("synthetic task insert failure"))
		}
	}); err != nil {
		t.Fatal(err)
	}
	w := createFleetWithQQ(t, r, token, true)
	var envelope struct {
		Code int    `json:"code"`
		Msg  string `json:"msg"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &envelope); err != nil || !injected || w.Code != 503 || envelope.Code != 503 || envelope.Msg != "unavailable" {
		t.Fatalf("injected=%v, response %d %s, decode=%v", injected, w.Code, w.Body, err)
	}
	assertFleetQQCounts(t, db, 0, 0, 0)
	if *webhooks != 0 {
		t.Fatalf("rolled-back fleet sent %d Webhook requests", *webhooks)
	}
}

func setupFleetQQContract(t *testing.T, db *gorm.DB, enabled, group bool) *int64 {
	t.Helper()
	previousRedis := global.Redis
	rc := redis.NewClient(&redis.Options{Addr: miniredis.RunT(t).Addr()})
	global.Redis = rc
	t.Cleanup(func() { global.Redis = previousRedis; _ = rc.Close() })
	models := append(model.QQOfficialModels(), &model.Fleet{}, &model.EveCharacter{}, &model.SystemConfig{}, &model.AuditEvent{}, &model.SystemWallet{})
	if err := db.AutoMigrate(models...); err != nil {
		t.Fatal(err)
	}
	// The fake pilot requires neither a token refresh nor a live ESI request.
	if err := db.Create(&model.EveCharacter{CharacterID: 1004, UserID: 4, CharacterName: "Pilot", CorporationID: 75, TokenInvalid: true}).Error; err != nil {
		t.Fatal(err)
	}
	previous := service.DefaultQQOfficialRuntime()
	runtime := service.NewQQOfficialRuntime(db, "synthetic-fleet-qq-route-deployment-key")
	service.SetDefaultQQOfficialRuntime(runtime)
	t.Cleanup(func() { service.SetDefaultQQOfficialRuntime(previous) })
	appID, secret := fleetQQFixtureAppID, "synthetic-fleet-qq-secret"
	if _, err := runtime.UpdateSettings(t.Context(), 4, service.QQOfficialSettingsUpdate{AppID: &appID, AppSecret: &secret}); err != nil {
		t.Fatal(err)
	}
	if enabled {
		if _, err := runtime.UpdateSettings(t.Context(), 4, service.QQOfficialSettingsUpdate{Enabled: &enabled}); err != nil {
			t.Fatal(err)
		}
	}
	if group {
		row := model.QQOfficialGroup{ID: "fleet-qq-group", AppID: appID, OpenID: "synthetic-group-0123456789", Alias: "Test group",
			Present: true, Authorized: true, NotificationEnabled: true, TestVerified: true, PushState: "allowed", FleetCorporation: 75}
		if err := db.Create(&row).Error; err != nil {
			t.Fatal(err)
		}
	}
	const webhookURL = "https://discord.com/api/webhooks/123/synthetic-test-only"
	var sent int64
	oldTransport := http.DefaultTransport
	http.DefaultTransport = fleetQQRecordingTransport(func(req *http.Request) (*http.Response, error) {
		if req.Method != http.MethodPost || req.URL.String() != webhookURL {
			t.Errorf("unexpected upstream request: %s %s", req.Method, req.URL)
			return nil, errors.New("outbound traffic prohibited in fixture")
		}
		sent++
		var fleetCount int64
		if err := db.Model(&model.Fleet{}).Count(&fleetCount).Error; err != nil || fleetCount != 1 {
			t.Errorf("Webhook ran before the fleet was committed: fleetCount=%d err=%v", fleetCount, err)
		}
		return &http.Response{StatusCode: http.StatusNoContent, Body: io.NopCloser(strings.NewReader(""))}, nil
	})
	t.Cleanup(func() { http.DefaultTransport = oldTransport })
	if err := service.NewWebhookService().SetConfig(&service.WebhookConfig{Type: "discord", URL: webhookURL, Enabled: true, FleetTemplate: "{title}"}); err != nil {
		t.Fatal(err)
	}
	return &sent
}

func createFleetWithQQ(t *testing.T, h http.Handler, token string, optIn bool) *httptest.ResponseRecorder {
	t.Helper()
	start := time.Now().UTC().Add(5 * time.Minute).Format(time.RFC3339)
	end := time.Now().UTC().Add(time.Hour).Format(time.RFC3339)
	body := fmt.Sprintf(`{"title":"Synthetic operation","character_id":1004,"importance":"cta","pap_count":1,"start_at":%q,"end_at":%q,"send_ping":true`, start, end)
	if optIn {
		body += `,"send_qq_ping":true`
	}
	req := httptest.NewRequest(http.MethodPost, "/api/v1/operation/fleets", strings.NewReader(body+"}"))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+token)
	w := httptest.NewRecorder()
	h.ServeHTTP(w, req)
	return w
}

func assertFleetQQCounts(t *testing.T, db *gorm.DB, wantFleets, wantIntents, wantTasks int64) {
	t.Helper()
	for _, check := range []struct {
		model any
		want  int64
	}{{&model.Fleet{}, wantFleets}, {&model.QQOfficialIntent{}, wantIntents}, {&model.QQOfficialTask{}, wantTasks}} {
		var count int64
		if err := db.Model(check.model).Count(&count).Error; err != nil || count != check.want {
			t.Errorf("%T count = %d (%v), want %d", check.model, count, err, check.want)
		}
	}
}
