// Package testutil supplies an isolated PostgreSQL schema for integration tests.
package testutil

import (
	"context"
	"errors"
	"fmt"
	"net/netip"
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/stdlib"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

// Postgres opens a disposable local test database from AMIYA_ADMISSION_TEST_DSN.
func Postgres(t *testing.T) *gorm.DB {
	t.Helper()
	return PostgresFromEnv(t, "AMIYA_ADMISSION_TEST_DSN", "")
}

// PostgresFromEnv gives each test an isolated schema without public in its search
// path. If requiredDatabase is empty, the database name must contain a test or
// audit component separated by underscores or hyphens. The DSN must point to a
// single local socket or loopback endpoint, not a tunnel to a live database.
func PostgresFromEnv(t *testing.T, env, requiredDatabase string) *gorm.DB {
	t.Helper()
	dsn := strings.TrimSpace(os.Getenv(env))
	if dsn == "" {
		t.Skipf("set %s for isolated PostgreSQL integration tests", env)
	}
	cfg, err := parseDisposablePostgresDSN(dsn, requiredDatabase)
	if err != nil {
		t.Fatalf("%s: %v", env, err)
	}

	name := "amiya_test_" + strings.ReplaceAll(uuid.NewString(), "-", "")
	identifier := pgx.Identifier{name}.Sanitize()
	// Do not inherit startup parameters such as PGOPTIONS, which could override
	// the private search path. The application name also identifies our sessions.
	cfg.RuntimeParams = map[string]string{"search_path": name, "application_name": name}
	conn := stdlib.OpenDB(*cfg)
	t.Cleanup(func() {
		if err := conn.Close(); err != nil {
			t.Errorf("close PostgreSQL test pool: %v", err)
		}
	})
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	var database string
	if err := conn.QueryRowContext(ctx, "SELECT current_database()").Scan(&database); err != nil {
		t.Fatalf("check PostgreSQL test database: %v", err)
	}
	if database != cfg.Database {
		t.Fatalf("PostgreSQL connected to database %q, expected %q", database, cfg.Database)
	}
	if _, err := conn.ExecContext(ctx, "CREATE SCHEMA "+identifier); err != nil {
		t.Fatalf("create PostgreSQL test schema: %v", err)
	}
	t.Cleanup(func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if _, err := conn.ExecContext(ctx, "DROP SCHEMA "+identifier+" CASCADE"); err != nil {
			t.Errorf("drop PostgreSQL test schema: %v", err)
		}
	})
	db, err := gorm.Open(postgres.New(postgres.Config{Conn: conn}), &gorm.Config{
		Logger: logger.Default.LogMode(logger.Silent), DisableForeignKeyConstraintWhenMigrating: true, DisableAutomaticPing: true,
	})
	if err != nil {
		t.Fatalf("open PostgreSQL test schema: %v", err)
	}
	return db
}

func parseDisposablePostgresDSN(dsn, requiredDatabase string) (*pgx.ConnConfig, error) {
	cfg, err := pgx.ParseConfig(dsn)
	if err != nil {
		// Parse errors can include connection string fragments containing secrets.
		return nil, errors.New("invalid PostgreSQL test DSN")
	}
	if requiredDatabase != "" {
		if cfg.Database != requiredDatabase {
			return nil, fmt.Errorf("PostgreSQL DSN must name the disposable database %q", requiredDatabase)
		}
	} else {
		words := strings.FieldsFunc(strings.ToLower(cfg.Database), func(r rune) bool { return r == '_' || r == '-' })
		if !slices.Contains(words, "test") && !slices.Contains(words, "audit") {
			return nil, errors.New("PostgreSQL DSN must name a disposable database (e.g. amiya_test)")
		}
	}
	if _, ok := cfg.RuntimeParams["hostaddr"]; ok || os.Getenv("PGHOSTADDR") != "" {
		return nil, errors.New("use a PostgreSQL Unix socket or loopback host, not hostaddr")
	}
	network, _ := pgconn.NetworkAddress(cfg.Host, cfg.Port)
	if network != "unix" && postgresLoopbackAddress(cfg.Host) == "" {
		return nil, errors.New("PostgreSQL test host must be a Unix socket, localhost or a loopback IP")
	}
	for _, fallback := range cfg.Fallbacks {
		// A TLS fallback on the same endpoint is safe, but failing over to
		// another server could put migrations and cleanup in different databases.
		if fallback.Host != cfg.Host || fallback.Port != cfg.Port {
			return nil, errors.New("PostgreSQL test DSN must not fail over to another endpoint")
		}
	}
	cfg.LookupFunc = func(_ context.Context, host string) ([]string, error) {
		if ip := postgresLoopbackAddress(host); ip != "" {
			return []string{ip}, nil
		}
		return nil, errors.New("PostgreSQL test host is not a loopback address")
	}
	return cfg, nil
}

func postgresLoopbackAddress(host string) string {
	if strings.EqualFold(host, "localhost") {
		// Never consult DNS or hosts-file aliases for a test database.
		return "127.0.0.1"
	}
	if addr, err := netip.ParseAddr(host); err == nil && addr.Unmap().IsLoopback() {
		return addr.Unmap().String()
	}
	return ""
}
