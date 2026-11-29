package testutil

import (
	"slices"
	"strings"
	"testing"
)

func TestParseDisposablePostgresDSN(t *testing.T) {
	t.Setenv("PGHOSTADDR", "")
	t.Setenv("PGSERVICE", "")
	t.Setenv("PGHOST", "inherited.example.invalid")
	t.Setenv("PGDATABASE", "production")
	for _, tc := range []struct {
		name, dsn, requiredDatabase string
		accepted                    bool
	}{
		{name: "Unix socket", dsn: "host=/tmp/pg-test dbname=admission_audit sslmode=disable", accepted: true},
		{name: "Unix socket URL", dsn: "postgresql:///amiya_test?host=%2Ftmp%2Fpg-test&sslmode=disable", accepted: true},
		{name: "IPv4 loopback", dsn: "postgres://127.0.0.1/amiya_test?sslmode=disable", accepted: true},
		{name: "IPv6 loopback", dsn: "postgres://[::1]/amiya_test?sslmode=disable", accepted: true},
		{name: "localhost SSL fallback", dsn: "host=localhost dbname=qq_official_test sslmode=prefer", requiredDatabase: "qq_official_test", accepted: true},
		{name: "explicit QQ database required", dsn: "host=/tmp/pg-test dbname=amiya_test sslmode=disable", requiredDatabase: "qq_official_test"},
		{name: "remote host", dsn: "host=example.invalid dbname=amiya_test sslmode=disable"},
		{name: "remote fallback", dsn: "host=127.0.0.1,example.invalid dbname=amiya_test sslmode=disable"},
		{name: "alternate local endpoint", dsn: "host=127.0.0.1,127.0.0.1 port=5432,5433 dbname=amiya_test sslmode=disable"},
		{name: "URL host override", dsn: "postgres://localhost/amiya_test?host=example.invalid&sslmode=disable"},
		{name: "inherited remote host", dsn: "dbname=amiya_test sslmode=disable"},
		{name: "hostaddr override", dsn: "host=localhost hostaddr=192.0.2.1 dbname=amiya_test sslmode=disable"},
		{name: "production database on local socket", dsn: "host=/tmp/pg-test dbname=amiya_eden sslmode=disable"},
		{name: "inherited production database", dsn: "host=/tmp/pg-test sslmode=disable"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			cfg, err := parseDisposablePostgresDSN(tc.dsn, tc.requiredDatabase)
			if (cfg != nil && err == nil) != tc.accepted {
				t.Fatalf("accepted = %t, want %t (err=%v)", err == nil, tc.accepted, err)
			}
		})
	}
}

func TestDisposablePostgresLookupDoesNotResolveDNS(t *testing.T) {
	t.Setenv("PGHOSTADDR", "")
	t.Setenv("PGSERVICE", "")
	cfg, err := parseDisposablePostgresDSN("host=localhost dbname=amiya_test sslmode=disable", "")
	if err != nil {
		t.Fatal(err)
	}
	if ips, err := cfg.LookupFunc(t.Context(), "localhost"); err != nil || !slices.Equal(ips, []string{"127.0.0.1"}) {
		t.Fatalf("localhost lookup = %v, %v", ips, err)
	}
	if ips, err := cfg.LookupFunc(t.Context(), "example.invalid"); err == nil || len(ips) != 0 {
		t.Fatalf("unexpected remote lookup result %v, %v", ips, err)
	}
}

func TestDisposablePostgresParseErrorOmitsPassword(t *testing.T) {
	const secret = "synthetic-password"
	_, err := parseDisposablePostgresDSN("postgres://test:"+secret+"@localhost:invalid/amiya_test", "")
	if err == nil || strings.Contains(err.Error(), secret) {
		t.Fatal("invalid DSN did not fail with a redacted error")
	}
}
