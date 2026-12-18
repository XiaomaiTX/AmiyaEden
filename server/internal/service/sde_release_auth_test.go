package service

import (
	"amiya-eden/internal/model"
	"net/http"
	"testing"
)

func TestSDEReleaseAuth(t *testing.T) {
	const api = "https://api.github.com/repos/garveen/eve-sde-converter/releases/latest"
	for _, tc := range []struct{ target, token, want string }{
		{api, " test-token ", "Bearer test-token"},
		{api, " ", ""},
		{api, model.SysConfigDefaultSDEAPIKey, ""},
		{"http://api.github.com", "test-token", ""},
		{"https://mirror.api.github.com", "test-token", ""},
		{"https://api.github.com.example.org", "test-token", ""},
		{"https://api.github.com:8443", "test-token", ""},
	} {
		req, err := http.NewRequest(http.MethodGet, tc.target, nil)
		if err != nil {
			t.Fatal(err)
		}
		// 模拟重定向继承上一跳的认证头。
		req.Header.Set("Authorization", "Bearer inherited")
		setSDEReleaseAuth(req, tc.token)
		if got := req.Header.Get("Authorization"); got != tc.want {
			t.Errorf("%s: got %q, want %q", tc.target, got, tc.want)
		}
	}
}
