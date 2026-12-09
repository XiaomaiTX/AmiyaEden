package router

import (
	"amiya-eden/global"
	"amiya-eden/internal/model"
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/alicebob/miniredis/v2"
	"github.com/redis/go-redis/v9"
)

func TestCorporationLedgerRoutesProtectReadAndEveryWrite(t *testing.T) {
	r, user, guest, admin := newFuxiHallRouteTestRouter(t)
	_ = global.Redis.Close()
	global.Redis = redis.NewClient(&redis.Options{Addr: miniredis.RunT(t).Addr()})
	if err := global.DB.AutoMigrate(&model.CorporationDebt{}, &model.CorporationRepayment{}, &model.EveCharacter{}, &model.AuditEvent{}); err != nil {
		t.Fatal(err)
	}
	for _, route := range []struct{ method, path string }{
		{http.MethodGet, "/summary"}, {http.MethodGet, "/debts"}, {http.MethodGet, "/debts/1"},
		{http.MethodPost, "/debts"}, {http.MethodPost, "/debts/1/repayments"}, {http.MethodPost, "/debts/1/reverse"}, {http.MethodPost, "/repayments/1/reverse"},
	} {
		for _, token := range []string{"", user, guest} {
			req := httptest.NewRequest(route.method, "/api/v1/system/corporation-ledger"+route.path, strings.NewReader("{}"))
			req.Header.Set("Content-Type", "application/json")
			if token != "" {
				req.Header.Set("Authorization", "Bearer "+token)
			}
			rec := httptest.NewRecorder()
			r.ServeHTTP(rec, req)
			if rec.Code != 401 && rec.Code != 403 {
				t.Fatalf("unauthorized %s %s: %d %s", route.method, route.path, rec.Code, rec.Body.String())
			}
		}
	}
	req := httptest.NewRequest(http.MethodGet, "/api/v1/system/corporation-ledger/summary", nil)
	req.Header.Set("Authorization", "Bearer "+admin)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)
	if !bytes.Contains(rec.Body.Bytes(), []byte(`"code":200`)) {
		t.Fatalf("admin read: %s", rec.Body.String())
	}
}

func TestCorporationLedgerHTTPRecordRepayReverseAndSummary(t *testing.T) {
	r, _, _, admin := newFuxiHallRouteTestRouter(t)
	_ = global.Redis.Close()
	global.Redis = redis.NewClient(&redis.Options{Addr: miniredis.RunT(t).Addr()})
	if err := global.DB.AutoMigrate(&model.CorporationDebt{}, &model.CorporationRepayment{}, &model.EveCharacter{}, &model.AuditEvent{}); err != nil {
		t.Fatal(err)
	}
	send := func(method, path, body string) []byte {
		t.Helper()
		req := httptest.NewRequest(method, "/api/v1/system/corporation-ledger"+path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+admin)
		rec := httptest.NewRecorder()
		r.ServeHTTP(rec, req)
		var envelope struct {
			Code int `json:"code"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &envelope); err != nil || rec.Code != http.StatusOK || envelope.Code != 200 {
			t.Fatalf("%s %s: %d %s", method, path, rec.Code, rec.Body.String())
		}
		return rec.Body.Bytes()
	}
	send(http.MethodPost, "/debts", `{"user_id":1,"amount":1000.29,"reason":"Goods held","business_date":"2026-12-07","request_id":"http-debt"}`)
	var page struct {
		Data struct {
			List []struct {
				ID         uint    `json:"id"`
				Amount     float64 `json:"amount"`
				UserID     uint    `json:"user_id"`
				OperatorID uint    `json:"operator_id"`
			} `json:"list"`
			Total int `json:"total"`
		} `json:"data"`
	}
	if err := json.Unmarshal(send(http.MethodGet, "/debts?user_id=1&page=1&page_size=1", ""), &page); err != nil {
		t.Fatal(err)
	}
	if page.Data.Total != 1 || len(page.Data.List) != 1 || page.Data.List[0].Amount != 1000.29 || page.Data.List[0].UserID != 1 || page.Data.List[0].OperatorID != 3 {
		t.Fatalf("page: %+v", page)
	}
	id := page.Data.List[0].ID
	send(http.MethodPost, fmt.Sprintf("/debts/%d/repayments", id), `{"amount":300.01,"reason":"Returned ISK","business_date":"2026-12-07","request_id":"http-pay"}`)
	var detail struct {
		Data struct {
			Debt struct {
				Repaid      float64 `json:"repaid"`
				Outstanding float64 `json:"outstanding"`
			} `json:"debt"`
			List []struct {
				ID uint `json:"id"`
			} `json:"list"`
		} `json:"data"`
	}
	if err := json.Unmarshal(send(http.MethodGet, fmt.Sprintf("/debts/%d", id), ""), &detail); err != nil {
		t.Fatal(err)
	}
	if detail.Data.Debt.Repaid != 300.01 || detail.Data.Debt.Outstanding != 700.28 || len(detail.Data.List) != 1 {
		t.Fatalf("detail: %+v", detail)
	}
	send(http.MethodPost, fmt.Sprintf("/repayments/%d/reverse", detail.Data.List[0].ID), `{"reason":"Wrong payment"}`)
	send(http.MethodPost, fmt.Sprintf("/debts/%d/reverse", id), `{"reason":"Wrong debtor"}`)
	var summary struct {
		Data struct {
			Totals struct {
				Debt        float64 `json:"debt"`
				Repaid      float64 `json:"repaid"`
				Outstanding float64 `json:"outstanding"`
			} `json:"totals"`
			Managers []struct {
				UserID uint `json:"user_id"`
			} `json:"managers"`
		} `json:"data"`
	}
	if err := json.Unmarshal(send(http.MethodGet, "/summary", ""), &summary); err != nil {
		t.Fatal(err)
	}
	if summary.Data.Totals.Debt != 0 || summary.Data.Totals.Repaid != 0 || summary.Data.Totals.Outstanding != 0 || len(summary.Data.Managers) != 1 || summary.Data.Managers[0].UserID != 1 {
		t.Fatalf("reversed totals/history: %+v", summary)
	}
}

func TestCorporationLedgerHTTPRejectsInvalidIDs(t *testing.T) {
	r, _, _, admin := newFuxiHallRouteTestRouter(t)
	_ = global.Redis.Close()
	global.Redis = redis.NewClient(&redis.Options{Addr: miniredis.RunT(t).Addr()})
	for _, id := range []string{"0", "-1", "4294967296"} {
		for _, route := range []struct{ method, path, body string }{
			{http.MethodGet, "/debts?user_id=" + id, ""},
			{http.MethodGet, "/debts/" + id, ""},
			{http.MethodPost, "/debts", fmt.Sprintf(`{"user_id":%s,"amount":1,"reason":"Held","business_date":"2026-12-07","request_id":"invalid-id"}`, id)},
			{http.MethodPost, "/debts/" + id + "/repayments", `{"amount":1,"reason":"Returned","business_date":"2026-12-07","request_id":"invalid-id"}`},
			{http.MethodPost, "/debts/" + id + "/reverse", `{"reason":"Wrong entry"}`},
			{http.MethodPost, "/repayments/" + id + "/reverse", `{"reason":"Wrong entry"}`},
		} {
			req := httptest.NewRequest(route.method, "/api/v1/system/corporation-ledger"+route.path, strings.NewReader(route.body))
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("Authorization", "Bearer "+admin)
			rec := httptest.NewRecorder()
			r.ServeHTTP(rec, req)
			if !bytes.Contains(rec.Body.Bytes(), []byte("corporationLedger.errors.invalid")) {
				t.Fatalf("%s %s: %d %s", route.method, route.path, rec.Code, rec.Body.String())
			}
		}
	}
}
