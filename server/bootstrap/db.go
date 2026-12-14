package bootstrap

import (
	"amiya-eden/global"
	"amiya-eden/internal/model"
	"amiya-eden/internal/service"
	"fmt"
	"time"

	"go.uber.org/zap"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
	"gorm.io/gorm/schema"
)

// InitDB 初始化 GORM PostgreSQL 数据库连接
func InitDB() {
	cfg := global.Config.Database

	businessTZ, err := global.Config.ResolveBusinessTimeZone()
	if err != nil {
		global.Logger.Fatal("业务时区配置无效，拒绝建立数据库连接", zap.Error(err))
	}

	dsn := fmt.Sprintf(
		"host=%s port=%d user=%s password=%s dbname=%s sslmode=%s TimeZone=%s",
		cfg.Host, cfg.Port, cfg.User, cfg.Password, cfg.DBName, cfg.SSLMode, businessTZ,
	)

	// GORM 日志级别
	gormLogLevel := logger.Warn
	if global.Config.Server.Mode == "debug" {
		gormLogLevel = logger.Info
	}

	db, err := gorm.Open(postgres.Open(dsn), &gorm.Config{
		Logger: logger.Default.LogMode(gormLogLevel),
		NamingStrategy: schema.NamingStrategy{
			SingularTable: true, // 禁用表名复数
		},
		// 禁止通过事务进行外键处理
		DisableForeignKeyConstraintWhenMigrating: true,
	})
	if err != nil {
		global.Logger.Fatal("数据库连接失败", zap.Error(err))
	}

	sqlDB, err := db.DB()
	if err != nil {
		global.Logger.Fatal("获取底层数据库连接失败", zap.Error(err))
	}

	sqlDB.SetMaxIdleConns(cfg.MaxIdleConns)
	sqlDB.SetMaxOpenConns(cfg.MaxOpenConns)
	sqlDB.SetConnMaxLifetime(time.Hour)

	global.DB = db
	global.Logger.Info("数据库连接成功", zap.String("host", cfg.Host), zap.String("db", cfg.DBName))

	// 创建当前版本模型表结构
	autoMigrate(db)
}

// autoMigrate 创建当前版本表结构并初始化业务必需内容
func autoMigrate(db *gorm.DB) {
	if err := db.AutoMigrate(
		&model.Announcement{}, &model.AnnouncementRead{}, &model.AnnouncementImage{},
		&model.User{},
		&model.MumbleIdentity{},
		&model.OperationLog{},
		&model.AuditEvent{},
		&model.AuditExportTask{},
		&model.EveCharacter{},
		&model.EveEntityNameCache{},
		&model.EveEntityTickerCache{},
		&model.SdeVersion{},
		// ESI 数据表
		&model.EveCharacterAsset{},
		&model.EveCharacterTitle{},
		&model.EveCharacterCloneBaseInfo{},
		&model.EveCharacterImplants{},
		&model.CharacterCorporationHistory{},
		&model.EveStructure{},
		&model.CorpStructureInfo{},
		&model.CorpStructureAssignment{},
		&model.FuelSalaryPayout{},
		&model.StructureServiceFuelRate{},
		&model.StructureServiceActivity{},
		&model.StructureServiceActivityCandidate{},
		&model.EveStation{},

		&model.EveKillmailList{},
		&model.EveKillmailItem{},
		&model.EveCharacterKillmail{},

		&model.EveCharacterContract{},
		&model.EveCharacterContractItem{},
		&model.EveCharacterContractBid{},

		&model.EVECharacterWallet{},
		&model.EVECharacterWalletJournal{},
		&model.EVECharacterWalletTransaction{},

		&model.EveCharacterSkill{},
		&model.EveCharacterSkills{},
		&model.EveCharacterSkillQueue{},

		&model.EveCharacterFitting{},
		&model.EveCharacterFittingItem{},
		// Fleet / Operation 相关表
		&model.Fleet{},
		&model.FleetMember{},
		&model.FleetPapLog{},
		&model.FleetInvite{},
		&model.SystemWallet{},
		&model.CorporationDebt{}, &model.CorporationRepayment{},
		&model.WalletTransaction{},
		&model.WalletLog{},
		// 商店相关表
		&model.ShopProduct{},
		&model.ShopOrder{},
		// SRP 补损相关表
		&model.SrpShipPrice{},
		&model.SrpApplication{},
		// 舰队配置相关表
		&model.FleetConfig{},
		&model.FleetConfigFitting{},
		&model.FleetConfigFittingItem{},
		&model.FleetConfigFittingItemReplacement{},
		// 军团技能计划相关表
		&model.SkillPlan{},
		&model.SkillPlanSkill{},
		&model.SkillPlanCheckCharacter{},
		&model.SkillPlanCheckPlan{},
		// 军团福利相关表
		&model.Welfare{},
		&model.WelfareSkillPlan{},
		&model.WelfareApplication{},
		// 新人帮扶相关表
		&model.MentorMenteeRelationship{},
		&model.MentorRewardStage{},
		&model.MentorRewardDistribution{},
		// 招募链接相关表
		&model.CaptainRefund{},
		&model.CaptainRefundClaim{},
		&model.NewbroRecruitment{},
		&model.NewbroRecruitmentEntry{},
		// 联盟 PAP 相关表
		&model.AlliancePAPRecord{},
		&model.AlliancePAPSummary{},
		&model.PAPTypeRate{},
		// 系统配置表
		&model.TaskSchedule{},
		&model.TaskExecution{},
		&model.SystemConfig{},
		&model.AdmissionApplication{}, &model.AdmissionCharacter{},
		&model.AdmissionCharacterClaim{}, &model.AdmissionEvidence{},
		&model.AdmissionProcessingEvent{}, &model.AdmissionSalary{},
		&model.BlacklistEntry{}, &model.BlacklistUnresolvedName{},
		&model.BlacklistRefreshRun{}, &model.BlacklistRefreshAttempt{},
		// 荣誉墙相关表
		&model.FuxiHallPage{},
		&model.FuxiHallCard{},
		// RBAC 权限相关表
		&model.UserRole{},
		&model.EsiRoleMapping{}, &model.EsiTitleMapping{},
		// ESI 自动权限映射表
		&model.EveCharacterCorpRole{},
		// 工单系统
		&model.Ticket{},
		&model.TicketCategory{},
		&model.TicketReply{},
		&model.TicketStatusHistory{},
		// 常用工具网站书签
		&model.ToolBookmark{},
		&model.GalaxyRegistrySystem{},
		&model.GalaxyRegistryEntry{},
	); err != nil {
		global.Logger.Fatal("数据库迁移失败", zap.Error(err))
	}
	if err := db.AutoMigrate(model.QQOfficialModels()...); err != nil {
		global.Logger.Fatal("QQ 官方机器人数据库迁移失败", zap.Error(err))
	}

	ensureCustomIndexes(db)
	ensureDefaultTicketCategories(db)
	page := model.NewDefaultFuxiHallPage(string(model.FuxiHallPageFame))
	if err := db.Where("page_key = ?", page.PageKey).FirstOrCreate(&page).Error; err != nil {
		global.Logger.Fatal("初始化荣誉墙页面失败", zap.Error(err))
	}

	if err := service.ReconcileStructureServiceCatalog(); err != nil {
		global.Logger.Warn("修复建筑服务目录失败", zap.Error(err))
	}
}

func ensureDefaultTicketCategories(db *gorm.DB) {
	defaults := []model.TicketCategory{
		{Name: "账号问题", NameEN: "Account Issues", SortOrder: 10, Enabled: true},
		{Name: "舰船装备问题", NameEN: "Ship & Equipment", SortOrder: 20, Enabled: true},
		{Name: "游戏操作问题", NameEN: "Gameplay Issues", SortOrder: 30, Enabled: true},
		{Name: "平台功能建议", NameEN: "Platform Feedback", SortOrder: 40, Enabled: true},
		{Name: "其他问题", NameEN: "Other Issues", SortOrder: 50, Enabled: true},
	}
	for i := range defaults {
		var count int64
		err := db.Model(&model.TicketCategory{}).
			Where("name = ? OR name_en = ?", defaults[i].Name, defaults[i].NameEN).
			Count(&count).Error
		if err != nil {
			global.Logger.Warn("检查默认工单分类失败", zap.Error(err), zap.String("name", defaults[i].Name))
			continue
		}
		if count > 0 {
			continue
		}
		if err := db.Create(&defaults[i]).Error; err != nil {
			global.Logger.Warn("创建默认工单分类失败", zap.Error(err), zap.String("name", defaults[i].Name))
		}
	}
}

func newbroCustomIndexStatements() []string {
	return []string{
		`CREATE UNIQUE INDEX IF NOT EXISTS idx_mentor_rel_active_mentee ON mentor_mentee_relationship (mentee_user_id) WHERE status IN ('pending', 'active') AND deleted_at IS NULL`,
	}
}

func userCustomIndexStatements() []string {
	return []string{
		`CREATE UNIQUE INDEX IF NOT EXISTS idx_user_qq_unique ON "user" (qq) WHERE qq IS NOT NULL AND qq <> ''`,
		`CREATE UNIQUE INDEX IF NOT EXISTS idx_user_discord_unique ON "user" (discord_id) WHERE discord_id IS NOT NULL AND discord_id <> ''`,
	}
}

func badgeCountIndexStatements() []string {
	return []string{
		// Badge count queries: SRP pending
		`CREATE INDEX IF NOT EXISTS idx_srp_application_review_payout ON srp_application (review_status, payout_status) WHERE deleted_at IS NULL`,
		// Badge count queries: welfare pending
		`CREATE INDEX IF NOT EXISTS idx_welfare_application_status ON welfare_application (status) WHERE deleted_at IS NULL`,
		// Badge count queries: shop orders pending
		`CREATE INDEX IF NOT EXISTS idx_shop_order_status ON shop_order (status) WHERE deleted_at IS NULL`,
		// Badge count queries: mentor pending by mentor
		`CREATE INDEX IF NOT EXISTS idx_mentor_rel_mentor_status ON mentor_mentee_relationship (mentor_user_id, status) WHERE deleted_at IS NULL`,
		// Dashboard: alliance PAP summary lookup
		`CREATE INDEX IF NOT EXISTS idx_alliance_pap_summary_main_char ON alliance_pap_summary (main_character, year, month) WHERE deleted_at IS NULL`,
	}
}

func galaxyRegistryIndexStatements() []string {
	return []string{
		`CREATE UNIQUE INDEX IF NOT EXISTS idx_galaxy_registry_entry_one_active_per_system ON galaxy_registry_entry (system_config_id) WHERE status = 'active' AND deleted_at IS NULL`,
		`CREATE INDEX IF NOT EXISTS idx_galaxy_registry_entry_validation_lookup ON galaxy_registry_entry (validation_status, actual_end_at) WHERE deleted_at IS NULL`,
	}
}

func ensureCustomIndexes(db *gorm.DB) {
	allStatements := append(newbroCustomIndexStatements(), userCustomIndexStatements()...)
	allStatements = append(allStatements, badgeCountIndexStatements()...)
	allStatements = append(allStatements, auditEventIndexStatements()...)
	allStatements = append(allStatements, toolBookmarkIndexStatements()...)
	allStatements = append(allStatements, galaxyRegistryIndexStatements()...)
	allStatements = append(allStatements, assetIndexStatements()...)
	for _, stmt := range allStatements {
		if err := db.Exec(stmt).Error; err != nil {
			global.Logger.Warn("创建自定义索引失败", zap.String("statement", stmt), zap.Error(err))
		}
	}
}

func toolBookmarkIndexStatements() []string {
	return []string{
		`CREATE INDEX IF NOT EXISTS idx_tool_bookmark_enabled_sort ON tool_bookmark (is_enabled, sort_order, id) WHERE deleted_at IS NULL`,
	}
}

func auditEventIndexStatements() []string {
	return []string{
		`CREATE INDEX IF NOT EXISTS idx_audit_event_occurred_category ON audit_event (occurred_at, category)`,
		`CREATE INDEX IF NOT EXISTS idx_audit_event_actor ON audit_event (actor_user_id)`,
		`CREATE INDEX IF NOT EXISTS idx_audit_event_target ON audit_event (target_user_id)`,
		`CREATE INDEX IF NOT EXISTS idx_audit_event_request_id ON audit_event (request_id)`,
	}
}

func assetIndexStatements() []string {
	return []string{
		`CREATE INDEX IF NOT EXISTS idx_eve_character_asset_char_loc ON eve_character_asset (character_id, location_id)`,
		`CREATE INDEX IF NOT EXISTS idx_eve_character_asset_char_type_loc ON eve_character_asset (character_id, location_type, location_id)`,
		`CREATE INDEX IF NOT EXISTS idx_eve_character_asset_char_item ON eve_character_asset (character_id, item_id)`,
		`CREATE INDEX IF NOT EXISTS idx_eve_character_asset_location ON eve_character_asset (location_id)`,
	}
}
