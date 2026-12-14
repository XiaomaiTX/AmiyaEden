package service

import (
	"amiya-eden/internal/model"
	"amiya-eden/internal/repository"
	"context"
	"errors"
	"strconv"
)

type WelfareSettings struct {
	AutoApproveFuxiCoinThreshold int `json:"auto_approve_fuxi_coin_threshold"`
}

// DefaultWelfareSettings 缺配置不播种，0 关闭。
func DefaultWelfareSettings() WelfareSettings {
	return WelfareSettings{
		AutoApproveFuxiCoinThreshold: 0,
	}
}

func (s WelfareSettings) Validate() error {
	if s.AutoApproveFuxiCoinThreshold < 0 {
		return errors.New("福利自动审批积分阈值不能小于 0")
	}
	return nil
}

type welfareSettingsConfigStore interface {
	GetInt(key string, defaultVal int) int
	GetStrict(key string) (string, bool, error)
	SetMany(items []repository.SysConfigUpsertItem) error
}

// welfareAutoApproveThresholdStrict 严格读取：缺配置不播种，0/错误/无效值关闭。
func welfareAutoApproveThresholdStrict(store welfareSettingsConfigStore) int {
	raw, found, err := store.GetStrict(model.SysConfigWelfareAutoApproveFuxiCoinThreshold)
	if err != nil || !found {
		return 0
	}
	value, err := strconv.Atoi(raw)
	if err != nil || value < 0 {
		return 0
	}
	return value
}

type WelfareSettingsService struct {
	cfgRepo  welfareSettingsConfigStore
	auditSvc *AuditService
}

func NewWelfareSettingsService() *WelfareSettingsService {
	return &WelfareSettingsService{
		cfgRepo:  repository.NewSysConfigRepository(),
		auditSvc: NewAuditService(),
	}
}

func (s *WelfareSettingsService) GetSettings() WelfareSettings {
	return WelfareSettings{
		AutoApproveFuxiCoinThreshold: welfareAutoApproveThresholdStrict(s.cfgRepo),
	}
}

func (s *WelfareSettingsService) UpdateSettings(cfg WelfareSettings) (WelfareSettings, error) {
	if err := cfg.Validate(); err != nil {
		return WelfareSettings{}, err
	}

	items := newSysConfigBatch(1).
		AddInt(
			model.SysConfigWelfareAutoApproveFuxiCoinThreshold,
			cfg.AutoApproveFuxiCoinThreshold,
			"福利自动审批积分阈值",
		).
		Items()

	if err := s.cfgRepo.SetMany(items); err != nil {
		return WelfareSettings{}, err
	}

	return cfg, nil
}

func (s *WelfareSettingsService) UpdateSettingsByOperator(cfg WelfareSettings, operatorID uint) (WelfareSettings, error) {
	updated, err := s.UpdateSettings(cfg)
	if err != nil {
		return WelfareSettings{}, err
	}
	if s.auditSvc != nil {
		_ = s.auditSvc.RecordEvent(context.Background(), AuditRecordInput{
			Category:     "config",
			Action:       "welfare_settings_update",
			ActorUserID:  operatorID,
			ResourceType: "system_config",
			ResourceID:   model.SysConfigWelfareAutoApproveFuxiCoinThreshold,
			Result:       model.AuditResultSuccess,
			Details: map[string]any{
				"auto_approve_fuxi_coin_threshold": updated.AutoApproveFuxiCoinThreshold,
			},
		})
	}
	return updated, nil
}
