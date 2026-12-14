package global

import (
	"amiya-eden/config"
	"amiya-eden/pkg/background"
	"context"
	"errors"
	"fmt"
	"strings"
	"sync"

	"github.com/redis/go-redis/v9"
	"github.com/robfig/cron/v3"
	"go.uber.org/zap"
	"gorm.io/gorm"
)

var (
	// Config 全局配置
	Config *config.Config

	// Logger 全局日志
	Logger *zap.Logger

	// DB 全局数据库连接
	DB *gorm.DB

	// Redis 全局 Redis 客户端
	Redis *redis.Client

	// Cron 全局定时任务调度器
	Cron *cron.Cron

	loggerMu                sync.RWMutex
	backgroundTaskManager   *background.Manager
	backgroundTaskManagerMu sync.RWMutex
)

func CurrentLogger() *zap.Logger {
	loggerMu.RLock()
	defer loggerMu.RUnlock()
	return Logger
}

func SetLogger(logger *zap.Logger) {
	loggerMu.Lock()
	defer loggerMu.Unlock()
	Logger = logger
}

func BackgroundTaskManager() *background.Manager {
	backgroundTaskManagerMu.RLock()
	defer backgroundTaskManagerMu.RUnlock()
	return backgroundTaskManager
}

func SetBackgroundTaskManager(manager *background.Manager) {
	backgroundTaskManagerMu.Lock()
	defer backgroundTaskManagerMu.Unlock()
	backgroundTaskManager = manager
}

func EnsureBackgroundTaskManager() *background.Manager {
	backgroundTaskManagerMu.Lock()
	defer backgroundTaskManagerMu.Unlock()

	if backgroundTaskManager == nil {
		backgroundTaskManager = background.New(context.Background(), func() *zap.Logger {
			return CurrentLogger()
		})
	}

	return backgroundTaskManager
}

func BackgroundContext() context.Context {
	if manager := BackgroundTaskManager(); manager != nil {
		return manager.Context()
	}
	return context.Background()
}

var (
	organizationIdentityMu sync.RWMutex
	organizationIdentity   OrganizationIdentityProvider
)

var ErrOrganizationIdentityUninitialized = errors.New("组织身份未初始化：启动尚未注入组织身份，拒绝回退任何内置军团身份")

func OrganizationIdentity() (OrganizationIdentityProvider, error) {
	organizationIdentityMu.RLock()
	defer organizationIdentityMu.RUnlock()

	if organizationIdentity == nil {
		return nil, ErrOrganizationIdentityUninitialized
	}
	return organizationIdentity, nil
}

func SetOrganizationIdentity(identity *InstallationIdentity) error {
	if identity != nil && identity.PrimaryCorporationID() <= 0 {
		return fmt.Errorf("组织身份注入被拒绝：主军团 ID=%d 非正数（身份未经构造器校验），拒绝注入且不改动现有身份",
			identity.PrimaryCorporationID())
	}

	var provider OrganizationIdentityProvider
	if identity != nil {
		provider = identity
	}

	organizationIdentityMu.Lock()
	defer organizationIdentityMu.Unlock()
	organizationIdentity = provider
	return nil
}

type OrganizationIdentityProvider interface {
	PrimaryCorporationID() int64
	DisplayName() string
	SiteTitle() string
	Slug() string
}

type InstallationIdentity struct {
	slug                 string
	primaryCorporationID int64
	displayName          string
	siteTitle            string
}

var _ OrganizationIdentityProvider = (*InstallationIdentity)(nil)

func NewInstallationIdentity(cfg *config.Config) (*InstallationIdentity, error) {
	if cfg == nil {
		return nil, errors.New("组织身份未初始化：安装配置未装载（Config 为 nil），必须显式配置 organization 块，不回退任何内置军团")
	}
	return NewInstallationIdentityFromOrganization(cfg.Organization)
}

func NewInstallationIdentityFromOrganization(org *config.OrganizationConfig) (*InstallationIdentity, error) {
	if org == nil {
		return nil, errors.New("组织身份未初始化：安装配置缺少 organization 块，必须显式配置主军团 ID、slug 与显示名称，不回退任何内置军团")
	}
	if org.PrimaryCorporationID <= 0 {
		return nil, fmt.Errorf("组织身份构造被拒绝：organization.primary_corporation_id=%d 非法，主军团 ID 必须是显式配置的正数，不允许隐式回退任何内置军团",
			org.PrimaryCorporationID)
	}

	return &InstallationIdentity{
		slug:                 org.Slug,
		primaryCorporationID: org.PrimaryCorporationID,
		displayName:          strings.TrimSpace(org.DisplayName),
		siteTitle:            strings.TrimSpace(org.SiteTitle),
	}, nil
}

func (i *InstallationIdentity) PrimaryCorporationID() int64 { return i.primaryCorporationID }

func (i *InstallationIdentity) DisplayName() string {
	if i.displayName != "" {
		return i.displayName
	}
	if i.siteTitle != "" {
		return i.siteTitle
	}
	return i.slug
}

func (i *InstallationIdentity) SiteTitle() string { return i.siteTitle }

func (i *InstallationIdentity) Slug() string { return i.slug }
