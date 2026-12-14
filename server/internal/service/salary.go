package service

import (
	"amiya-eden/global"
	"amiya-eden/internal/model"
	"amiya-eden/internal/repository"
	"context"
	"errors"
	"fmt"
	"math"
	"strconv"

	"gorm.io/gorm"
)

type SalarySettings struct {
	Recruitment          float64 `json:"recruitment"`
	WelfareDelivery      float64 `json:"welfare_delivery"`
	ShopDelivery         float64 `json:"shop_delivery"`
	SRPPayout            float64 `json:"srp_payout"`
	FCSalary             float64 `json:"fc_salary"`
	FCSalaryMonthlyLimit int     `json:"fc_salary_monthly_limit"`
}

type SalaryService struct {
	repo *repository.SysConfigRepository
}

type OperationSalaryRates struct {
	Recruitment     float64 `json:"recruitment"`
	WelfareDelivery float64 `json:"welfare_delivery"`
	ShopDelivery    float64 `json:"shop_delivery"`
	SRPPayout       float64 `json:"srp_payout"`
}

// Read-only operation rates are available to signed-in operators for their
// confirmation dialogs. FC limits and configuration writes remain admin-only.
func (s *SalaryService) OperationRates() (*OperationSalaryRates, error) {
	rates := &OperationSalaryRates{}
	err := global.DB.Transaction(func(tx *gorm.DB) error {
		for _, item := range []struct {
			key    string
			target *float64
		}{
			{model.SysConfigSalaryRecruitment, &rates.Recruitment},
			{model.SysConfigSalaryWelfare, &rates.WelfareDelivery},
			{model.SysConfigSalaryShop, &rates.ShopDelivery},
			{model.SysConfigSalarySRP, &rates.SRPPayout},
		} {
			amount, _, err := salaryAmountStrictTx(tx, item.key)
			if err != nil {
				return err
			}
			*item.target = amount
		}
		return nil
	})
	return rates, err
}

func NewSalaryService() *SalaryService {
	return &SalaryService{repo: repository.NewSysConfigRepository()}
}

func (s *SalaryService) Settings() (*SalarySettings, error) {
	settings := &SalarySettings{}
	err := global.DB.Transaction(func(tx *gorm.DB) error {
		for _, item := range []struct {
			key    string
			target *float64
		}{
			{model.SysConfigSalaryRecruitment, &settings.Recruitment},
			{model.SysConfigSalaryWelfare, &settings.WelfareDelivery},
			{model.SysConfigSalaryShop, &settings.ShopDelivery},
			{model.SysConfigSalarySRP, &settings.SRPPayout},
			{model.SysConfigPAPFCSalary, &settings.FCSalary},
		} {
			amount, _, err := salaryAmountStrictTx(tx, item.key)
			if err != nil {
				return err
			}
			*item.target = amount
		}
		limit, _, err := salaryIntStrictTx(tx, model.SysConfigPAPFCSalaryLimit)
		if err != nil {
			return err
		}
		settings.FCSalaryMonthlyLimit = limit
		return nil
	})
	return settings, err
}

func (s *SalaryService) Update(settings SalarySettings, operatorID uint) (*SalarySettings, error) {
	for _, amount := range []float64{settings.Recruitment, settings.WelfareDelivery, settings.ShopDelivery, settings.SRPPayout, settings.FCSalary} {
		if !validSalaryAmount(amount) {
			return nil, errors.New("工资必须为非负金额，最多保留两位小数")
		}
	}
	if settings.FCSalaryMonthlyLimit < 0 {
		return nil, errors.New("FC 工资月度次数上限不能小于 0")
	}
	items := newSysConfigBatch(6).
		AddFloat64(model.SysConfigSalaryRecruitment, settings.Recruitment, "招新工资").
		AddFloat64(model.SysConfigSalaryWelfare, settings.WelfareDelivery, "福利发放工资").
		AddFloat64(model.SysConfigSalaryShop, settings.ShopDelivery, "商城发货工资").
		AddFloat64(model.SysConfigSalarySRP, settings.SRPPayout, "补损发放工资").
		AddFloat64(model.SysConfigPAPFCSalary, settings.FCSalary, "FC 工资").
		AddInt(model.SysConfigPAPFCSalaryLimit, settings.FCSalaryMonthlyLimit, "FC 工资每月上限次数").Items()
	if err := s.repo.SetMany(items); err != nil {
		return nil, err
	}
	_ = NewAuditService().RecordEvent(context.Background(), AuditRecordInput{
		Category: "config", Action: "salary_settings_update", ActorUserID: operatorID,
		ResourceType: "system_config", ResourceID: "salary", Result: model.AuditResultSuccess,
		Details: map[string]any{"settings": settings},
	})
	return &settings, nil
}

func validSalaryAmount(amount float64) bool {
	return !math.IsNaN(amount) && !math.IsInf(amount, 0) && amount >= 0 && amount <= 1e12 && math.Abs(amount*100-math.Round(amount*100)) < 0.001
}

// Salary amounts are read strictly inside the caller's transaction: a missing
// row means the category is unpaid and must not be materialized with a
// historical default. An explicit row is still validated, so an invalid value
// fails the surrounding operation instead of silently paying a default.
func salaryAmountStrictTx(tx *gorm.DB, key string) (float64, bool, error) {
	raw, found, err := repository.NewSysConfigRepository().GetStrictTx(tx, key)
	if err != nil || !found {
		return 0, found, err
	}
	amount, err := strconv.ParseFloat(raw, 64)
	if err != nil || !validSalaryAmount(amount) {
		return 0, false, errors.New("工资配置无效，请联系管理员调整配置")
	}
	return amount, true, nil
}

func salaryIntStrictTx(tx *gorm.DB, key string) (int, bool, error) {
	raw, found, err := repository.NewSysConfigRepository().GetStrictTx(tx, key)
	if err != nil || !found {
		return 0, found, err
	}
	value, err := strconv.Atoi(raw)
	if err != nil || value < 0 {
		return 0, false, errors.New("工资配置无效，请联系管理员调整配置")
	}
	return value, true, nil
}

// Recruitment salary is read strictly through the caller's transaction: a
// missing row means no invitation salary and must not be materialized with the
// historical default. An explicit row is still validated, so an invalid value
// fails the surrounding transaction instead of silently paying a default.
func recruitmentSalaryAmountTx(tx *gorm.DB) (float64, bool, error) {
	return salaryAmountStrictTx(tx, model.SysConfigSalaryRecruitment)
}

// The caller holds the source row lock and commits its terminal transition in
// this transaction. Automatic paths must not call this human-operation helper.
// A missing or zero rate means the operation completes unpaid: no wallet write,
// no configuration row materialized. An invalid explicit value fails closed.
func payOperationSalaryTx(tx *gorm.DB, operatorID uint, key, refType, refID, reason string) error {
	if operatorID == 0 {
		return nil
	}
	amount, found, err := salaryAmountStrictTx(tx, key)
	if err != nil || !found || amount == 0 {
		return err
	}
	if err := NewSysWalletService().ApplyWalletDeltaByOperatorTx(tx, operatorID, operatorID, amount, reason, refType, refID); err != nil {
		return fmt.Errorf("发放操作工资失败: %w", err)
	}
	return nil
}
