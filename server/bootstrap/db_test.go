package bootstrap

import (
	"amiya-eden/internal/model"
	"strings"
	"testing"

	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

func TestCustomIndexesKeepMentorAndRemoveCaptainBinding(t *testing.T) {
	for _, stmt := range newbroCustomIndexStatements() {
		if strings.Contains(stmt, "newbro_captain_affiliation") {
			t.Fatal("obsolete index remains")
		}
	}
	if !strings.Contains(strings.Join(newbroCustomIndexStatements(), " "), "idx_mentor_rel_active_mentee") {
		t.Fatal("mentor index missing")
	}
}

func TestUserQQUniqueIndexEnforcesUniqueNonEmptyQQ(t *testing.T) {
	db, err := gorm.Open(sqlite.Open("file:user_qq_unique_index?mode=memory&cache=shared"), &gorm.Config{
		Logger: logger.Default.LogMode(logger.Silent),
	})
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}

	if err := db.AutoMigrate(&model.User{}); err != nil {
		t.Fatalf("auto migrate user: %v", err)
	}

	for _, stmt := range userCustomIndexStatements() {
		if err := db.Exec(stmt).Error; err != nil {
			t.Fatalf("create qq unique index: %v", err)
		}
	}

	if err := db.Create(&model.User{Nickname: "A", QQ: "12345"}).Error; err != nil {
		t.Fatalf("create first user: %v", err)
	}

	if err := db.Create(&model.User{Nickname: "B", QQ: "12345"}).Error; err == nil {
		t.Fatal("expected duplicate qq insert to fail")
	}

	if err := db.Create(&model.User{Nickname: "C", QQ: ""}).Error; err != nil {
		t.Fatalf("create first blank qq user: %v", err)
	}

	if err := db.Create(&model.User{Nickname: "D", QQ: ""}).Error; err != nil {
		t.Fatalf("create second blank qq user: %v", err)
	}

	if err := db.Create(&model.User{Nickname: "E", DiscordID: "discord"}).Error; err != nil {
		t.Fatalf("create first discord user: %v", err)
	}

	if err := db.Create(&model.User{Nickname: "F", DiscordID: "discord"}).Error; err == nil {
		t.Fatal("expected duplicate discord insert to fail")
	}
}
