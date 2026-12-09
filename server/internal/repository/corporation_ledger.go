package repository

import (
	"amiya-eden/global"
	"amiya-eden/internal/model"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type CorporationLedgerRepository struct{ db *gorm.DB }

func NewCorporationLedgerRepository() *CorporationLedgerRepository {
	return &CorporationLedgerRepository{db: global.DB}
}
func (r *CorporationLedgerRepository) Transaction(fn func(*gorm.DB, *CorporationLedgerRepository) error) error {
	return r.db.Transaction(func(tx *gorm.DB) error { return fn(tx, &CorporationLedgerRepository{db: tx}) })
}

func ledgerRepaymentTotals(db *gorm.DB) *gorm.DB {
	return db.Model(&model.CorporationRepayment{}).Select("debt_id, SUM(amount_cents) AS repaid_cents").Where("reversed_at IS NULL").Group("debt_id")
}
func (r *CorporationLedgerRepository) withRepaymentTotals(debts *gorm.DB) *gorm.DB {
	return debts.Select("d.*, COALESCE(p.repaid_cents, 0) AS repaid_cents").
		Joins("LEFT JOIN (?) AS p ON p.debt_id = d.id", ledgerRepaymentTotals(r.db))
}
func (r *CorporationLedgerRepository) ListDebts(userID uint, page, size int) ([]model.CorporationDebtRow, int64, error) {
	q := r.db.Table("corporation_debt AS d")
	if userID != 0 {
		q = q.Where("d.user_id = ?", userID)
	}
	var count int64
	if err := q.Session(&gorm.Session{}).Count(&count).Error; err != nil {
		return nil, 0, err
	}
	rows := make([]model.CorporationDebtRow, 0)
	err := r.withRepaymentTotals(q).Order("d.business_date DESC, d.id DESC").Offset((page - 1) * size).Limit(size).Scan(&rows).Error
	return rows, count, err
}
func (r *CorporationLedgerRepository) GetDebt(id uint) (*model.CorporationDebtRow, error) {
	var row model.CorporationDebtRow
	result := r.withRepaymentTotals(r.db.Table("corporation_debt AS d")).Where("d.id = ?", id).Limit(1).Scan(&row)
	if result.Error != nil {
		return nil, result.Error
	}
	if result.RowsAffected == 0 {
		return nil, gorm.ErrRecordNotFound
	}
	return &row, nil
}
func (r *CorporationLedgerRepository) LockDebt(id uint) (*model.CorporationDebt, error) {
	var row model.CorporationDebt
	err := r.db.Clauses(clause.Locking{Strength: "UPDATE"}).First(&row, id).Error
	return &row, err
}
func (r *CorporationLedgerRepository) LockDebtForRead(id uint) error {
	return r.db.Select("id").Clauses(clause.Locking{Strength: "SHARE"}).First(&model.CorporationDebt{}, id).Error
}
func (r *CorporationLedgerRepository) RepaymentTotal(debtID uint) (int64, error) {
	var total int64
	err := r.db.Model(&model.CorporationRepayment{}).Where("debt_id = ? AND reversed_at IS NULL", debtID).
		Select("COALESCE(SUM(amount_cents),0)").Scan(&total).Error
	return total, err
}
func (r *CorporationLedgerRepository) Summary() ([]model.CorporationManagerTotal, error) {
	rows := make([]model.CorporationManagerTotal, 0)
	err := r.db.Table("corporation_debt AS d").
		Select("d.user_id, SUM(CASE WHEN d.reversed_at IS NULL THEN d.amount_cents ELSE 0 END) AS debt_cents, SUM(CASE WHEN d.reversed_at IS NULL THEN COALESCE(p.repaid_cents,0) ELSE 0 END) AS repaid_cents").
		Joins("LEFT JOIN (?) AS p ON p.debt_id = d.id", ledgerRepaymentTotals(r.db)).
		Group("d.user_id").Order("d.user_id ASC").Scan(&rows).Error
	return rows, err
}
func (r *CorporationLedgerRepository) ListRepayments(debtID uint, page, size int) ([]model.CorporationRepayment, int64, error) {
	q := r.db.Model(&model.CorporationRepayment{}).Where("debt_id = ?", debtID)
	var count int64
	if err := q.Count(&count).Error; err != nil {
		return nil, 0, err
	}
	rows := make([]model.CorporationRepayment, 0)
	err := q.Order("business_date DESC, id DESC").Offset((page - 1) * size).Limit(size).Find(&rows).Error
	return rows, count, err
}
func (r *CorporationLedgerRepository) GetRepayment(id uint) (*model.CorporationRepayment, error) {
	var row model.CorporationRepayment
	err := r.db.First(&row, id).Error
	return &row, err
}
func (r *CorporationLedgerRepository) DebtByRequest(id string) (*model.CorporationDebt, error) {
	var row model.CorporationDebt
	err := r.db.Where("request_id = ?", id).First(&row).Error
	return &row, err
}
func (r *CorporationLedgerRepository) RepaymentByRequest(id string) (*model.CorporationRepayment, error) {
	var row model.CorporationRepayment
	err := r.db.Where("request_id = ?", id).First(&row).Error
	return &row, err
}
func (r *CorporationLedgerRepository) CreateDebt(row *model.CorporationDebt) (bool, error) {
	result := r.db.Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "request_id"}}, DoNothing: true}).Create(row)
	return result.RowsAffected == 1, result.Error
}
func (r *CorporationLedgerRepository) CreateRepayment(row *model.CorporationRepayment) (bool, error) {
	result := r.db.Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "request_id"}}, DoNothing: true}).Create(row)
	return result.RowsAffected == 1, result.Error
}
func (r *CorporationLedgerRepository) ReverseDebt(id, actor uint, reason string, at time.Time) error {
	return r.db.Model(&model.CorporationDebt{}).Where("id = ?", id).Updates(map[string]interface{}{"reversed_at": at, "reversed_by": actor, "reversal_reason": reason}).Error
}
func (r *CorporationLedgerRepository) ReverseRepayment(id, actor uint, reason string, at time.Time) error {
	return r.db.Model(&model.CorporationRepayment{}).Where("id = ?", id).Updates(map[string]interface{}{"reversed_at": at, "reversed_by": actor, "reversal_reason": reason}).Error
}
func (r *CorporationLedgerRepository) Names(ids []uint) (map[uint]string, error) {
	if len(ids) == 0 {
		return map[uint]string{}, nil
	}
	type namedUser struct {
		ID   uint
		Name string
	}
	rows := make([]namedUser, 0)
	err := r.db.Table("\"user\" AS u").Select("u.id, COALESCE(NULLIF(u.nickname,''), ec.character_name, '') AS name").
		Joins("LEFT JOIN eve_character AS ec ON ec.character_id = u.primary_character_id").Where("u.id IN ?", ids).Scan(&rows).Error
	names := make(map[uint]string, len(rows))
	for _, row := range rows {
		names[row.ID] = row.Name
	}
	return names, err
}
