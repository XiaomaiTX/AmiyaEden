package repository

import (
	"amiya-eden/global"
	"amiya-eden/internal/model"
	"errors"
	"gorm.io/gorm"
	"strings"
	"time"
)

const blacklistWriteBatchSize = 500

type BlacklistRepository struct{}

func NewBlacklistRepository() *BlacklistRepository {
	return &BlacklistRepository{}
}

type BlacklistEntryFilter struct {
	Kind    string
	Keyword string
}

var likeEscaper = strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)

// A digits-only keyword is an exact QQ number or character ID; anything else is
// a case-insensitive substring of a character or Discord name. QQ numbers are
// never substring-matched, so a prefix of a number cannot produce a false hit.
func applyBlacklistEntryFilter(db *gorm.DB, filter BlacklistEntryFilter) *gorm.DB {
	if filter.Kind != "" {
		db = db.Where("kind = ?", filter.Kind)
	}
	keyword := strings.TrimSpace(filter.Keyword)
	if keyword == "" {
		return db
	}
	if isASCIIDigits(keyword) {
		return db.Where("value = ? AND kind IN ?", keyword, []string{model.BlacklistKindCharacter, model.BlacklistKindQQ})
	}
	pattern := "%" + likeEscaper.Replace(strings.ToLower(keyword)) + "%"
	return db.Where("kind IN ? AND LOWER(display) LIKE ? ESCAPE '\\'", []string{model.BlacklistKindCharacter, model.BlacklistKindDiscord}, pattern)
}

func isASCIIDigits(s string) bool {
	for _, r := range s {
		if r < '0' || r > '9' {
			return false
		}
	}
	return s != ""
}

func (r *BlacklistRepository) List(page, size int, filter BlacklistEntryFilter) ([]model.BlacklistEntry, int64, error) {
	var total int64
	if err := applyBlacklistEntryFilter(global.DB.Model(&model.BlacklistEntry{}), filter).Count(&total).Error; err != nil {
		return nil, 0, err
	}
	rows := make([]model.BlacklistEntry, 0, size)
	err := applyBlacklistEntryFilter(global.DB.Model(&model.BlacklistEntry{}), filter).
		Order("kind ASC, LOWER(display) ASC, id ASC").
		Offset((page - 1) * size).
		Limit(size).
		Find(&rows).Error
	return rows, total, err
}

func (r *BlacklistRepository) ListAllEntriesTx(tx *gorm.DB) ([]model.BlacklistEntry, error) {
	var rows []model.BlacklistEntry
	err := tx.Order("id ASC").Find(&rows).Error
	return rows, err
}

func blacklistCandidatePredicate(columnPrefix string, characters, qqs, discords []string) (string, []any) {
	var conditions []string
	var args []any
	for _, set := range []struct {
		kind   string
		values []string
	}{
		{model.BlacklistKindCharacter, characters},
		{model.BlacklistKindQQ, qqs},
		{model.BlacklistKindDiscord, discords},
	} {
		if len(set.values) == 0 {
			continue
		}
		placeholders := strings.TrimSuffix(strings.Repeat("?,", len(set.values)), ",")
		conditions = append(conditions, "("+columnPrefix+"kind = ? AND "+columnPrefix+"value IN ("+placeholders+"))")
		args = append(args, set.kind)
		for _, value := range set.values {
			args = append(args, value)
		}
	}
	return strings.Join(conditions, " OR "), args
}

// FindEntriesTx returns the entries equal to any of the given character IDs, QQ
// numbers or Discord keys, each set matched only against its own kind. Callers
// pass values already normalized like stored entries.
func (r *BlacklistRepository) FindEntriesTx(tx *gorm.DB, characters, qqs, discords []string) ([]model.BlacklistEntry, error) {
	rows := make([]model.BlacklistEntry, 0)
	condition, args := blacklistCandidatePredicate("", characters, qqs, discords)
	if condition == "" {
		return rows, nil
	}
	err := tx.Where(condition, args...).Order("kind ASC, LOWER(display) ASC, id ASC").Find(&rows).Error
	return rows, err
}

const (
	blacklistSnapshotQueryPrefix = `
WITH blacklist_published_run AS (
	SELECT id, source_fingerprint, lookup_failed, attempt_id FROM blacklist_refresh_run
	ORDER BY id DESC
	LIMIT 1
),
blacklist_trusted_run AS (
	SELECT 1 FROM blacklist_published_run
	WHERE lookup_failed = 0 AND source_fingerprint = ?
		AND attempt_id > 0
		AND EXISTS (
			SELECT 1 FROM blacklist_refresh_attempt AS published_attempt
			WHERE published_attempt.id = blacklist_published_run.attempt_id
				AND published_attempt.source_fingerprint = blacklist_published_run.source_fingerprint
				AND published_attempt.status = ?
				AND published_attempt.id = (
					SELECT MAX(latest_attempt.id) FROM blacklist_refresh_attempt AS latest_attempt
					WHERE latest_attempt.source_fingerprint = published_attempt.source_fingerprint
				)
		)
)
SELECT e.id, e.kind, e.value, e.display, e.reason, e.created_at, e.updated_at
FROM blacklist_trusted_run
LEFT JOIN blacklist_entry AS e ON `

	blacklistSnapshotQuerySuffix = `
ORDER BY e.kind ASC, LOWER(e.display) ASC, e.id ASC`
)

type blacklistSnapshotRow struct {
	ID        *uint
	Kind      string
	Value     string
	Display   string
	Reason    string
	CreatedAt *time.Time
	UpdatedAt *time.Time
}

func (r *BlacklistRepository) FindEntriesForSnapshotTx(tx *gorm.DB, fingerprint string, characters, qqs, discords []string) (rows []model.BlacklistEntry, available bool, err error) {
	fingerprint = strings.TrimSpace(fingerprint)
	if fingerprint == "" {
		return nil, false, nil
	}
	condition, args := blacklistCandidatePredicate("e.", characters, qqs, discords)
	if condition == "" {
		condition = "1 = 0"
	}
	var scanned []blacklistSnapshotRow
	if err := tx.Raw(blacklistSnapshotQueryPrefix+condition+blacklistSnapshotQuerySuffix, append([]any{fingerprint, model.BlacklistRefreshAttemptSucceeded}, args...)...).Scan(&scanned).Error; err != nil {
		return nil, false, err
	}
	if len(scanned) == 0 {
		return nil, false, nil
	}
	rows = make([]model.BlacklistEntry, 0, len(scanned))
	for _, row := range scanned {
		if row.ID == nil {
			continue
		}
		entry := model.BlacklistEntry{ID: *row.ID, Kind: row.Kind, Value: row.Value, Display: row.Display, Reason: row.Reason}
		if row.CreatedAt != nil {
			entry.CreatedAt = *row.CreatedAt
		}
		if row.UpdatedAt != nil {
			entry.UpdatedAt = *row.UpdatedAt
		}
		rows = append(rows, entry)
	}
	return rows, true, nil
}

func (r *BlacklistRepository) ListUnresolvedNamesTx(tx *gorm.DB) ([]model.BlacklistUnresolvedName, error) {
	var rows []model.BlacklistUnresolvedName
	err := tx.Order("id ASC").Find(&rows).Error
	return rows, err
}

func (r *BlacklistRepository) CreateEntriesTx(tx *gorm.DB, rows []model.BlacklistEntry) error {
	if len(rows) == 0 {
		return nil
	}
	return tx.CreateInBatches(rows, blacklistWriteBatchSize).Error
}

func (r *BlacklistRepository) UpdateEntryTx(tx *gorm.DB, id uint, display, reason string) error {
	return tx.Model(&model.BlacklistEntry{}).Where("id = ?", id).
		Updates(map[string]any{"display": display, "reason": reason}).Error
}

func (r *BlacklistRepository) DeleteEntriesTx(tx *gorm.DB, ids []uint) error {
	return deleteByIDsInBatches(tx, &model.BlacklistEntry{}, ids)
}

func (r *BlacklistRepository) CreateUnresolvedNamesTx(tx *gorm.DB, rows []model.BlacklistUnresolvedName) error {
	if len(rows) == 0 {
		return nil
	}
	return tx.CreateInBatches(rows, blacklistWriteBatchSize).Error
}

func (r *BlacklistRepository) DeleteUnresolvedNamesTx(tx *gorm.DB, ids []uint) error {
	return deleteByIDsInBatches(tx, &model.BlacklistUnresolvedName{}, ids)
}

func deleteByIDsInBatches(tx *gorm.DB, value any, ids []uint) error {
	for start := 0; start < len(ids); start += blacklistWriteBatchSize {
		end := min(start+blacklistWriteBatchSize, len(ids))
		if err := tx.Where("id IN ?", ids[start:end]).Delete(value).Error; err != nil {
			return err
		}
	}
	return nil
}

func (r *BlacklistRepository) CreateRefreshRunTx(tx *gorm.DB, run *model.BlacklistRefreshRun) error {
	return tx.Create(run).Error
}

func (r *BlacklistRepository) LatestPublishedRefreshRunTx(tx *gorm.DB) (*model.BlacklistRefreshRun, error) {
	var runs []model.BlacklistRefreshRun
	if err := tx.Model(&model.BlacklistRefreshRun{}).Order("id DESC").Limit(1).Find(&runs).Error; err != nil {
		return nil, err
	}
	if len(runs) == 0 {
		return nil, nil
	}
	return &runs[0], nil
}

// LatestRefreshRun returns nil when no refresh has ever succeeded.
func (r *BlacklistRepository) LatestRefreshRun() (*model.BlacklistRefreshRun, error) {
	var run model.BlacklistRefreshRun
	err := global.DB.Order("finished_at DESC, id DESC").First(&run).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &run, nil
}

var ErrRefreshAttemptNotRunning = errors.New("blacklist refresh attempt is not running")

var errRefreshAttemptCreate = errors.New("blacklist refresh attempt create did not insert exactly one row")

func (r *BlacklistRepository) CreateRefreshAttemptRunningTx(tx *gorm.DB, sourceFingerprint string, startedAt time.Time) (*model.BlacklistRefreshAttempt, error) {
	if tx == nil {
		return nil, ErrNilTx
	}
	attempt := &model.BlacklistRefreshAttempt{
		SourceFingerprint: sourceFingerprint,
		Status:            model.BlacklistRefreshAttemptRunning,
		StartedAt:         startedAt,
	}
	result := tx.Create(attempt)
	if result.Error != nil {
		return nil, result.Error
	}
	if result.RowsAffected != 1 {
		return nil, errRefreshAttemptCreate
	}
	return attempt, nil
}

func (r *BlacklistRepository) MarkRefreshAttemptSucceededTx(tx *gorm.DB, id uint, finishedAt time.Time) error {
	return finishRefreshAttemptTx(tx, id, model.BlacklistRefreshAttemptSucceeded, finishedAt)
}

func (r *BlacklistRepository) MarkRefreshAttemptFailedTx(tx *gorm.DB, id uint, finishedAt time.Time) error {
	return finishRefreshAttemptTx(tx, id, model.BlacklistRefreshAttemptFailed, finishedAt)
}

func finishRefreshAttemptTx(tx *gorm.DB, id uint, status string, finishedAt time.Time) error {
	if tx == nil {
		return ErrNilTx
	}
	result := tx.Model(&model.BlacklistRefreshAttempt{}).
		Where("id = ? AND status = ?", id, model.BlacklistRefreshAttemptRunning).
		Updates(map[string]any{"status": status, "finished_at": finishedAt})
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return ErrRefreshAttemptNotRunning
	}
	return nil
}
