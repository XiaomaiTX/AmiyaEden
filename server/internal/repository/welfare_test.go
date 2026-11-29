package repository

import (
	"amiya-eden/global"
	"amiya-eden/internal/model"
	"slices"
	"strings"
	"testing"

	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

func TestBuildGetApplicationByIDForUpdateQueryUsesRowLock(t *testing.T) {
	db := newDryRunPostgresDB(t)

	query := buildGetApplicationByIDForUpdateQuery(db, 42).
		Session(&gorm.Session{DryRun: true}).
		First(&model.WelfareApplication{})
	sql := query.Statement.SQL.String()

	if !strings.Contains(sql, `FROM "welfare_application"`) {
		t.Fatalf("expected welfare_application select, got SQL: %s", sql)
	}
	if !strings.Contains(sql, `WHERE welfare_application.id =`) && !strings.Contains(sql, `WHERE "welfare_application"."id" =`) && !strings.Contains(sql, `WHERE id =`) {
		t.Fatalf("expected application id filter, got SQL: %s", sql)
	}
	if !strings.Contains(sql, `FOR UPDATE`) {
		t.Fatalf("expected row lock query to use FOR UPDATE, got SQL: %s", sql)
	}
	lockingClause, ok := query.Statement.Clauses["FOR"]
	if !ok {
		t.Fatalf("expected FOR locking clause to be present, got clauses: %#v", query.Statement.Clauses)
	}
	lockingExpr, ok := lockingClause.Expression.(clause.Locking)
	if !ok {
		t.Fatalf("expected FOR clause to use clause.Locking, got %T", lockingClause.Expression)
	}
	if lockingExpr.Strength != "UPDATE" {
		t.Fatalf("expected UPDATE row lock strength, got %q", lockingExpr.Strength)
	}
}

func TestBuildApplicationsByUserIDQueryAppliesUserStatusAndPagination(t *testing.T) {
	db := newDryRunPostgresDB(t)

	sql := db.ToSQL(func(tx *gorm.DB) *gorm.DB {
		return buildApplicationsByUserIDQuery(tx.Model(&model.WelfareApplication{}), 42, "delivered").
			Order("id DESC").
			Offset(20).
			Limit(10).
			Find(&[]model.WelfareApplication{})
	})

	if !strings.Contains(sql, `FROM "welfare_application"`) {
		t.Fatalf("expected welfare_application select, got SQL: %s", sql)
	}
	if !strings.Contains(sql, `user_id =`) {
		t.Fatalf("expected user-scoped filter, got SQL: %s", sql)
	}
	if !strings.Contains(sql, `status =`) {
		t.Fatalf("expected status filter, got SQL: %s", sql)
	}
	if !strings.Contains(sql, `ORDER BY id DESC`) {
		t.Fatalf("expected newest-first ordering, got SQL: %s", sql)
	}
	if !strings.Contains(sql, `LIMIT 10`) {
		t.Fatalf("expected page size limit, got SQL: %s", sql)
	}
	if !strings.Contains(sql, `OFFSET 20`) {
		t.Fatalf("expected page offset, got SQL: %s", sql)
	}
}

func TestListWelfareHistorySearchAndPagination(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	conn, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	conn.SetMaxOpenConns(1)
	t.Cleanup(func() { _ = conn.Close() })
	previous := global.DB
	global.DB = db
	t.Cleanup(func() { global.DB = previous })
	if err := db.AutoMigrate(&model.User{}, &model.WelfareApplication{}); err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&model.User{BaseModel: model.BaseModel{ID: 11}, Nickname: "BumbleBee", Status: 1}).Error; err != nil {
		t.Fatal(err)
	}
	// Each identity matches through exactly one field. Imported records may have no user.
	uid := uint(11)
	rows := []model.WelfareApplication{
		{BaseModel: model.BaseModel{ID: 1}, WelfareID: 5, UserID: &uid, CharacterName: "Different pilot", QQ: "1001", Status: "delivered"},
		{BaseModel: model.BaseModel{ID: 2}, WelfareID: 5, CharacterName: "Worker BEe", QQ: "1002", Status: "rejected"},
		{BaseModel: model.BaseModel{ID: 3}, WelfareID: 5, CharacterName: "Imported pilot", QQ: "92031", Status: "delivered"},
		{BaseModel: model.BaseModel{ID: 4}, WelfareID: 5, UserID: &uid, CharacterName: "Pending pilot", QQ: "1004", Status: "requested"},
		{BaseModel: model.BaseModel{ID: 5}, WelfareID: 5, CharacterName: "Unrelated pilot", QQ: "1005", Status: "delivered"},
	}
	if err := db.Create(&rows).Error; err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name    string
		keyword string
		page    int
		want    []uint
		total   int64
	}{
		{"character match on first page", "bEe", 1, []uint{2}, 2},
		{"nickname match on second page", "bEe", 2, []uint{1}, 2},
		{"page past last result retains total", "bEe", 3, nil, 2},
		{"QQ match for imported applicant", "92031", 1, []uint{3}, 1},
		{"no match", "missing", 1, nil, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			items, total, err := NewWelfareRepository().ListApplicationsPaginated(tc.page, 1, WelfareApplicationFilter{
				Keyword: tc.keyword, StatusIn: []string{"delivered", "rejected"},
			})
			if err != nil {
				t.Fatal(err)
			}
			var ids []uint
			for _, item := range items {
				ids = append(ids, item.ID)
			}
			if total != tc.total || !slices.Equal(ids, tc.want) {
				t.Fatalf("history search %q page %d: IDs %v total %d, want IDs %v total %d", tc.keyword, tc.page, ids, total, tc.want, tc.total)
			}
		})
	}
}

func TestBuildListApplicationsPaginatedQuerySelectsEvidenceOnlyWhenRequested(t *testing.T) {
	db := newDryRunPostgresDB(t)

	pendingSQL := db.ToSQL(func(tx *gorm.DB) *gorm.DB {
		return buildListApplicationsPaginatedQuery(tx.Model(&model.WelfareApplication{}), WelfareApplicationFilter{
			Status:               model.WelfareAppStatusRequested,
			IncludeEvidenceImage: true,
		}).Order("welfare_application.id DESC").Offset(0).Limit(20).Find(&[]model.WelfareApplication{})
	})
	if !strings.Contains(pendingSQL, "evidence_image") {
		t.Fatalf("expected pending welfare query to select evidence_image, got SQL: %s", pendingSQL)
	}

	historySQL := db.ToSQL(func(tx *gorm.DB) *gorm.DB {
		return buildListApplicationsPaginatedQuery(tx.Model(&model.WelfareApplication{}), WelfareApplicationFilter{
			StatusIn: []string{model.WelfareAppStatusDelivered, model.WelfareAppStatusRejected},
		}).Order("welfare_application.id DESC").Offset(0).Limit(20).Find(&[]model.WelfareApplication{})
	})
	if strings.Contains(historySQL, "evidence_image") {
		t.Fatalf("expected history welfare query to omit evidence_image, got SQL: %s", historySQL)
	}
}
