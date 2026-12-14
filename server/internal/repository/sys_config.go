package repository

import (
	"amiya-eden/global"
	"amiya-eden/internal/model"
	"amiya-eden/pkg/cache"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"strconv"
	"time"
)

const (
	sysConfigCachePrefix = "sys_config:"
	sysConfigCacheTTL    = 10 * time.Minute
)

// SysConfigRepository 系统配置（key/value）数据访问层，带 Redis 缓存
type SysConfigRepository struct{}

type SysConfigUpsertItem struct {
	Key   string
	Value string
	Desc  string
}

func NewSysConfigRepository() *SysConfigRepository {
	return &SysConfigRepository{}
}

func cacheKey(key string) string { return sysConfigCachePrefix + key }

func sysConfigCacheAvailable() bool {
	return global.Redis != nil
}

func buildSysConfigBatchUpsertQuery(db *gorm.DB, items []SysConfigUpsertItem) *gorm.DB {
	rows := make([]model.SystemConfig, 0, len(items))
	for _, item := range items {
		rows = append(rows, model.SystemConfig{
			Key:   item.Key,
			Value: item.Value,
			Desc:  item.Desc,
		})
	}

	return db.Clauses(clause.OnConflict{
		Columns:   []clause.Column{{Name: "key"}},
		DoUpdates: clause.AssignmentColumns([]string{"value", "desc", "updated_at"}),
	}).Create(&rows)
}

// Get 获取配置值字符串；若不存在返回 defaultVal
func (r *SysConfigRepository) Get(key, defaultVal string) (string, error) {
	ctx := context.Background()

	// 1. 先查缓存
	if sysConfigCacheAvailable() {
		if val, err := cache.GetString(ctx, cacheKey(key)); err == nil {
			return val, nil
		}
	}

	// 2. 查数据库
	var cfg model.SystemConfig
	err := global.DB.Where("key = ?", key).First(&cfg).Error
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			// 写入默认值到 DB
			if saveErr := r.Set(key, defaultVal, ""); saveErr != nil {
				return defaultVal, nil
			}
			return defaultVal, nil
		}
		return defaultVal, err
	}

	// 3. 回写缓存
	if sysConfigCacheAvailable() {
		_ = cache.SetString(ctx, cacheKey(key), cfg.Value, sysConfigCacheTTL)
	}
	return cfg.Value, nil
}

// GetIfExists 获取配置值字符串；key 不存在时返回 ("", false)，且不回写默认值
func (r *SysConfigRepository) GetIfExists(key string) (string, bool) {
	var cfg model.SystemConfig
	err := global.DB.Where("key = ?", key).First(&cfg).Error
	if err != nil {
		return "", false
	}
	return cfg.Value, true
}

func getStrictFrom(db *gorm.DB, key string) (string, bool, error) {
	var cfg model.SystemConfig
	err := db.Where("key = ?", key).First(&cfg).Error
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return "", false, nil
		}
		return "", false, err
	}
	return cfg.Value, true, nil
}

func (r *SysConfigRepository) GetStrict(key string) (string, bool, error) {
	return getStrictFrom(global.DB, key)
}

var ErrNilTx = errors.New("repository: nil transaction")

func (r *SysConfigRepository) GetStrictTx(tx *gorm.DB, key string) (string, bool, error) {
	if tx == nil {
		return "", false, ErrNilTx
	}
	return getStrictFrom(tx, key)
}

// GetTx reads and, when necessary, persists a setting through an existing
// transaction. Callers must use this inside the transaction that owns the
// surrounding write so a second database connection is not opened.
func (r *SysConfigRepository) GetTx(tx *gorm.DB, key, defaultVal string) (string, error) {
	if tx == nil {
		return r.Get(key, defaultVal)
	}

	var cfg model.SystemConfig
	err := tx.Where("key = ?", key).First(&cfg).Error
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			if saveErr := buildSysConfigBatchUpsertQuery(tx, []SysConfigUpsertItem{{
				Key:   key,
				Value: defaultVal,
			}}).Error; saveErr != nil {
				return defaultVal, saveErr
			}
			return defaultVal, nil
		}
		return defaultVal, err
	}
	return cfg.Value, nil
}

// Set 设置配置值并使缓存失效
func (r *SysConfigRepository) Set(key, value, desc string) error {
	return r.SetMany([]SysConfigUpsertItem{{
		Key:   key,
		Value: value,
		Desc:  desc,
	}})
}

func (r *SysConfigRepository) SetMany(items []SysConfigUpsertItem) error {
	if len(items) == 0 {
		return nil
	}

	if err := global.DB.Transaction(func(tx *gorm.DB) error {
		return buildSysConfigBatchUpsertQuery(tx, items).Error
	}); err != nil {
		return err
	}

	ctx := context.Background()
	if sysConfigCacheAvailable() {
		for _, item := range items {
			_ = cache.SetString(ctx, cacheKey(item.Key), item.Value, sysConfigCacheTTL)
		}
	}
	return nil
}

// DeleteMany 删除一组配置并使缓存失效
func (r *SysConfigRepository) DeleteMany(keys []string) error {
	if len(keys) == 0 {
		return nil
	}
	if err := global.DB.Where("key IN ?", keys).Delete(&model.SystemConfig{}).Error; err != nil {
		return err
	}
	if sysConfigCacheAvailable() {
		ctx := context.Background()
		for _, key := range keys {
			_ = cache.Del(ctx, cacheKey(key))
		}
	}
	return nil
}

// GetString 获取 string 配置；不存在时返回 defaultVal
func (r *SysConfigRepository) GetString(key string, defaultVal string) string {
	raw, err := r.Get(key, defaultVal)
	if err != nil {
		return defaultVal
	}
	return raw
}

// GetFloat 获取 float64 配置；解析失败或不存在时返回 defaultVal
func (r *SysConfigRepository) GetFloat(key string, defaultVal float64) float64 {
	raw, err := r.Get(key, fmt.Sprintf("%g", defaultVal))
	if err != nil {
		return defaultVal
	}
	v, err := strconv.ParseFloat(raw, 64)
	if err != nil {
		return defaultVal
	}
	return v
}

// GetInt64 获取 int64 配置；解析失败或不存在时返回 defaultVal
func (r *SysConfigRepository) GetInt64(key string, defaultVal int64) int64 {
	raw, err := r.Get(key, strconv.FormatInt(defaultVal, 10))
	if err != nil {
		return defaultVal
	}
	v, err := strconv.ParseInt(raw, 10, 64)
	if err != nil {
		return defaultVal
	}
	return v
}

// GetInt 获取 int 配置；解析失败或不存在时返回 defaultVal
func (r *SysConfigRepository) GetInt(key string, defaultVal int) int {
	raw, err := r.Get(key, strconv.Itoa(defaultVal))
	if err != nil {
		return defaultVal
	}
	v, err := strconv.Atoi(raw)
	if err != nil {
		return defaultVal
	}
	return v
}

// GetIntTx reads an integer setting through the supplied transaction. It is
// used by services that already hold a write transaction so the fallback
// value is not persisted through a second connection.
func (r *SysConfigRepository) GetIntTx(tx *gorm.DB, key string, defaultVal int) int {
	if tx == nil {
		return r.GetInt(key, defaultVal)
	}

	raw, err := r.GetTx(tx, key, strconv.Itoa(defaultVal))
	if err != nil {
		return defaultVal
	}
	v, err := strconv.Atoi(raw)
	if err != nil {
		return defaultVal
	}
	return v
}

// GetBool 获取 bool 配置；解析失败或不存在时返回 defaultVal
func (r *SysConfigRepository) GetBool(key string, defaultVal bool) bool {
	def := "false"
	if defaultVal {
		def = "true"
	}
	raw, err := r.Get(key, def)
	if err != nil {
		return defaultVal
	}
	v, err := strconv.ParseBool(raw)
	if err != nil {
		return defaultVal
	}
	return v
}

// GetInt64Slice 获取 int64 数组配置；解析失败或不存在时返回 defaultVal
func (r *SysConfigRepository) GetInt64Slice(key string, defaultVal []int64) ([]int64, error) {
	raw, err := r.Get(key, "")
	if err != nil {
		return defaultVal, nil
	}
	if raw == "" {
		return defaultVal, nil
	}

	var result []int64
	if err := json.Unmarshal([]byte(raw), &result); err != nil {
		return defaultVal, nil
	}
	return result, nil
}

// SetInt64Slice 设置 int64 数组配置并使缓存失效
func (r *SysConfigRepository) SetInt64Slice(key string, value []int64, desc string) error {
	data, err := json.Marshal(value)
	if err != nil {
		return err
	}
	return r.Set(key, string(data), desc)
}

const corpPolicyMaterializedV1Allow = `{"version":1,"default_mode":"allow","policies":[]}`

const corpPolicyMaterializedDesc = "军团能力策略配置"

func buildCorporationPolicyMaterializationQuery(tx *gorm.DB, now time.Time) *gorm.DB {
	return tx.Exec(
		`INSERT INTO system_config ("key", "value", "desc", "updated_at")`+
			` VALUES (?, ?, ?, ?)`+
			` ON CONFLICT ("key") DO UPDATE`+
			` SET "value" = excluded."value", "desc" = excluded."desc", "updated_at" = excluded."updated_at"`+
			` WHERE COALESCE(system_config."value", '') = ''`,
		model.SysConfigCorporationAccessPolicies,
		corpPolicyMaterializedV1Allow,
		corpPolicyMaterializedDesc,
		now,
	)
}

func (r *SysConfigRepository) MaterializeCorporationPolicyDefaultTx(tx *gorm.DB) (bool, error) {
	if tx == nil {
		return false, ErrNilTx
	}

	result := buildCorporationPolicyMaterializationQuery(tx, time.Now().UTC())
	if result.Error != nil {
		return false, result.Error
	}
	return result.RowsAffected > 0, nil
}
