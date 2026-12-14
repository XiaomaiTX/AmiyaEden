package utils

import (
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"amiya-eden/internal/model"
	"amiya-eden/internal/repository"

	"gorm.io/gorm"
)

var ErrAllowCorporationsConfigInvalid = errors.New("allow corporations config is invalid")

var ErrAllowCorporationsConfigRead = errors.New("allow corporations config could not be read")

var ErrAllowCorporationsPrimaryInvalid = errors.New("allow corporations primary id is invalid")

func ValidateAllowCorporations(corporationIDs []int64) error {
	for _, corporationID := range corporationIDs {
		if corporationID <= 0 {
			return fmt.Errorf("corporation id must be positive: %d", corporationID)
		}
	}

	return nil
}

func NormalizeAllowCorporationsForPrimary(primaryID int64, ids []int64) ([]int64, error) {
	if primaryID <= 0 {
		return nil, fmt.Errorf("%w: %d", ErrAllowCorporationsPrimaryInvalid, primaryID)
	}

	normalized := make([]int64, 0, len(ids)+1)
	seen := map[int64]struct{}{primaryID: {}}

	normalized = append(normalized, primaryID)
	for _, corporationID := range ids {
		if corporationID <= 0 {
			continue
		}
		if _, exists := seen[corporationID]; exists {
			continue
		}
		seen[corporationID] = struct{}{}
		normalized = append(normalized, corporationID)
	}

	return normalized, nil
}

func LoadAllowCorporationsForPrimary(primaryID int64) ([]int64, error) {
	raw, found, err := loadAllowCorporationsRaw(primaryID)
	if err != nil {
		return nil, err
	}
	return normalizeLoadedAllowCorporations(primaryID, raw, found)
}

func LoadAllowCorporationsForPrimaryTx(tx *gorm.DB, primaryID int64) ([]int64, error) {
	if primaryID <= 0 {
		return nil, fmt.Errorf("%w: %d", ErrAllowCorporationsPrimaryInvalid, primaryID)
	}

	raw, found, err := repository.NewSysConfigRepository().GetStrictTx(tx, model.SysConfigAllowCorporations)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrAllowCorporationsConfigRead, err)
	}
	return normalizeLoadedAllowCorporations(primaryID, raw, found)
}

func loadAllowCorporationsRaw(primaryID int64) (string, bool, error) {
	if primaryID <= 0 {
		return "", false, fmt.Errorf("%w: %d", ErrAllowCorporationsPrimaryInvalid, primaryID)
	}
	raw, found, err := repository.NewSysConfigRepository().GetStrict(model.SysConfigAllowCorporations)
	if err != nil {
		return "", false, fmt.Errorf("%w: %w", ErrAllowCorporationsConfigRead, err)
	}
	return raw, found, nil
}

func normalizeLoadedAllowCorporations(primaryID int64, raw string, found bool) ([]int64, error) {
	if !found {
		return NormalizeAllowCorporationsForPrimary(primaryID, nil)
	}
	corporationIDs, err := decodeAllowCorporationsArray(raw)
	if err != nil {
		return nil, err
	}
	return NormalizeAllowCorporationsForPrimary(primaryID, corporationIDs)
}

func decodeAllowCorporationsArray(raw string) ([]int64, error) {
	decoder := json.NewDecoder(strings.NewReader(raw))
	decoder.UseNumber()

	var value any
	if err := decoder.Decode(&value); err != nil {
		return nil, fmt.Errorf("%w: %w", ErrAllowCorporationsConfigInvalid, err)
	}
	if decoder.More() {
		return nil, fmt.Errorf("%w: trailing content after JSON array", ErrAllowCorporationsConfigInvalid)
	}

	elements, ok := value.([]any)
	if !ok {
		return nil, fmt.Errorf("%w: expected a JSON array of corporation ids", ErrAllowCorporationsConfigInvalid)
	}

	corporationIDs := make([]int64, 0, len(elements))
	for _, element := range elements {
		number, ok := element.(json.Number)
		if !ok {
			return nil, fmt.Errorf("%w: corporation id must be a number", ErrAllowCorporationsConfigInvalid)
		}
		corporationID, err := number.Int64()
		if err != nil {
			return nil, fmt.Errorf("%w: corporation id must be an integer: %s", ErrAllowCorporationsConfigInvalid, number.String())
		}
		if err := ValidateAllowCorporations([]int64{corporationID}); err != nil {
			return nil, fmt.Errorf("%w: %w", ErrAllowCorporationsConfigInvalid, err)
		}
		corporationIDs = append(corporationIDs, corporationID)
	}
	return corporationIDs, nil
}
