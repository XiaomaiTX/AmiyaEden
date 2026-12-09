package model

import "time"

// Ledger originals are immutable; corrections retain the original and reversal metadata.
type CorporationLedgerEntry struct {
	ID             uint      `gorm:"primarykey"`
	AmountCents    int64     `gorm:"not null;check:amount_cents > 0"`
	Reason         string    `gorm:"size:500;not null"`
	BusinessDate   string    `gorm:"size:10;not null"`
	RequestID      string    `gorm:"size:64;not null;uniqueIndex"`
	OperatorID     uint      `gorm:"not null"`
	CreatedAt      time.Time `gorm:"autoCreateTime"`
	ReversedAt     *time.Time
	ReversedBy     uint
	ReversalReason string `gorm:"size:500"`
}

type CorporationDebt struct {
	CorporationLedgerEntry
	UserID uint `gorm:"not null;index"`
}

func (CorporationDebt) TableName() string { return "corporation_debt" }

type CorporationRepayment struct {
	CorporationLedgerEntry
	DebtID uint `gorm:"not null;index"`
}

func (CorporationRepayment) TableName() string { return "corporation_repayment" }

// Query projections retain exact cents through the service layer.
type CorporationDebtRow struct {
	CorporationDebt
	RepaidCents int64
}

type CorporationManagerTotal struct {
	UserID      uint
	DebtCents   int64
	RepaidCents int64
}
