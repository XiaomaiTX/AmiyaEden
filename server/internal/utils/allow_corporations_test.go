package utils

import (
	"errors"
	"slices"
	"testing"

	"amiya-eden/internal/model"
)

const (
	synthPrimaryA int64 = 990000001
	synthPrimaryB int64 = 990000002
)

func TestNormalizeAllowCorporationsForPrimary(t *testing.T) {
	ids := []int64{98000001, 98000001, -1, 98000002}

	for _, primaryID := range []int64{synthPrimaryA, synthPrimaryB} {
		got, err := NormalizeAllowCorporationsForPrimary(primaryID, ids)
		if err != nil {
			t.Fatalf("primary %d: unexpected error: %v", primaryID, err)
		}
		if want := []int64{primaryID, 98000001, 98000002}; !slices.Equal(got, want) {
			t.Fatalf("primary %d scope: got %v, want %v", primaryID, got, want)
		}
	}

	if got, err := NormalizeAllowCorporationsForPrimary(0, ids); !errors.Is(err, ErrAllowCorporationsPrimaryInvalid) || got != nil {
		t.Fatalf("expected ErrAllowCorporationsPrimaryInvalid with nil result, got %v / %v", got, err)
	}
}

func TestValidateAllowCorporations(t *testing.T) {
	t.Run("accepts positive corporation ids", func(t *testing.T) {
		if err := ValidateAllowCorporations([]int64{model.SystemCorporationID, 98000001}); err != nil {
			t.Fatalf("expected no error, got %v", err)
		}
	})

	t.Run("rejects non positive corporation ids", func(t *testing.T) {
		if err := ValidateAllowCorporations([]int64{model.SystemCorporationID, 0}); err == nil {
			t.Fatal("expected validation error for non positive corporation id")
		}
	})
}
