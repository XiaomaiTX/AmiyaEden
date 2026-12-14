package service

import (
	"amiya-eden/global"
	"amiya-eden/internal/model"
	"amiya-eden/internal/repository"
	"encoding/json"
	"slices"

	"gorm.io/gorm"
)

type AdmissionService struct {
	repo     *repository.AdmissionRepository
	roleRepo *repository.RoleRepository
	userRepo *repository.UserRepository
	charRepo *repository.EveCharacterRepository
	// blacklistRepo screens applicants; see blacklistHitsTx.
	blacklistRepo *repository.BlacklistRepository
}

func NewAdmissionService() *AdmissionService {
	return &AdmissionService{repo: repository.NewAdmissionRepository(), roleRepo: repository.NewRoleRepository(), userRepo: repository.NewUserRepository(), charRepo: repository.NewEveCharacterRepository(), blacklistRepo: repository.NewBlacklistRepository()}
}

type AdmissionCharacterOption struct {
	CharacterID   int64  `json:"character_id"`
	CharacterName string `json:"character_name"`
	CorporationID int64  `json:"corporation_id"`
}

type AdmissionTarget struct {
	CorporationID    int64    `json:"corporation_id"`
	Name             string   `json:"name"`
	RequiredEvidence []string `json:"required_evidence"`
}

func ApplicationRequiredEvidence(app *model.AdmissionApplication) []string {
	if app.Kind == model.AdmissionKindAlt {
		return []string{}
	}
	if app.RequiredEvidenceJSON == nil {
		return []string{}
	}
	var kinds []string
	if err := json.Unmarshal([]byte(*app.RequiredEvidenceJSON), &kinds); err != nil || kinds == nil {
		return []string{}
	}
	return kinds
}

func encodeRequiredEvidence(kinds []string) *string {
	if kinds == nil {
		kinds = []string{}
	}
	encoded, err := json.Marshal(kinds)
	if err != nil {
		return nil
	}
	value := string(encoded)
	return &value
}

type AdmissionContext struct {
	IsMember                 bool                       `json:"is_member"`
	CanCreateNewMember       bool                       `json:"can_create_new_member"`
	CanCreateAlt             bool                       `json:"can_create_alt"`
	QQ                       string                     `json:"qq"`
	DiscordID                string                     `json:"discord_id"`
	Targets                  []AdmissionTarget          `json:"targets"`
	Characters               []AdmissionCharacterOption `json:"characters"`
	ReviewableCorporationIDs []int64                    `json:"reviewable_corporation_ids"`
}

func admissionTargets() []AdmissionTarget {
	if global.Config == nil || global.Config.Organization == nil {
		return []AdmissionTarget{}
	}
	configured := global.Config.Organization.AdmissionTargets
	targets := make([]AdmissionTarget, 0, len(configured))
	for _, target := range configured {
		required := slices.Clone(target.RequiredEvidence)
		if required == nil {
			required = []string{}
		}
		targets = append(targets, AdmissionTarget{CorporationID: target.CorporationID, Name: target.DisplayName, RequiredEvidence: required})
	}
	return targets
}

func admissionTargetRequirements(corporationID int64) ([]string, bool) {
	if global.Config == nil || global.Config.Organization == nil {
		return nil, false
	}
	for _, target := range global.Config.Organization.AdmissionTargets {
		if target.CorporationID != corporationID {
			continue
		}
		return slices.Clone(target.RequiredEvidence), true
	}
	return nil, false
}

func admissionTargetOpen(corporationID int64) bool {
	for _, target := range admissionTargets() {
		if target.CorporationID == corporationID {
			return true
		}
	}
	return false
}

func (s *AdmissionService) reviewCandidateCorporations(db *gorm.DB) ([]int64, error) {
	historical, err := s.repo.HistoricalTargetCorporationIDs(db)
	if err != nil {
		return nil, err
	}
	ids := make([]int64, 0, len(historical)+2)
	seen := make(map[int64]struct{}, len(historical)+2)
	for _, id := range historical {
		if id <= 0 {
			continue
		}
		if _, duplicate := seen[id]; duplicate {
			continue
		}
		seen[id] = struct{}{}
		ids = append(ids, id)
	}
	for _, target := range admissionTargets() {
		if target.CorporationID <= 0 {
			continue
		}
		if _, duplicate := seen[target.CorporationID]; duplicate {
			continue
		}
		seen[target.CorporationID] = struct{}{}
		ids = append(ids, target.CorporationID)
	}
	slices.Sort(ids)
	return ids, nil
}

// Website access may allow other corporations; admission membership is limited
// to the corporations accepting applications (organization.admission_targets).
func hasAdmissionMemberCharacter(characters []model.EveCharacter) bool {
	for _, character := range characters {
		for _, target := range admissionTargets() {
			if character.CorporationID == target.CorporationID {
				return true
			}
		}
	}
	return false
}

func (s *AdmissionService) Context(userID uint) (*AdmissionContext, error) {
	user, err := s.userRepo.GetByID(userID)
	if err != nil {
		return nil, err
	}
	characters, err := s.charRepo.ListByUserID(userID)
	if err != nil {
		return nil, err
	}
	scope, err := s.reviewableCorporations(global.DB, userID)
	if err != nil {
		return nil, err
	}
	isMember := hasAdmissionMemberCharacter(characters)
	options := make([]AdmissionCharacterOption, 0, len(characters))
	for _, character := range characters {
		options = append(options, AdmissionCharacterOption{CharacterID: character.CharacterID, CharacterName: character.CharacterName, CorporationID: character.CorporationID})
	}
	return &AdmissionContext{
		IsMember: isMember, CanCreateNewMember: !isMember && user.ProfileComplete(), CanCreateAlt: isMember && user.ProfileComplete(),
		QQ: user.QQ, DiscordID: user.DiscordID, Targets: admissionTargets(), Characters: options, ReviewableCorporationIDs: scope,
	}, nil
}

// Recruitment authority always comes from local snapshots with corporation
// provenance, never from a cached global recruiter claim in a JWT.
func (s *AdmissionService) qualifyingRecruiterCorporations(db *gorm.DB, userID uint) ([]int64, error) {
	candidates, err := s.reviewCandidateCorporations(db)
	if err != nil || len(candidates) == 0 {
		return nil, err
	}
	return s.repo.UserCorporationsWithRoles(db, userID, candidates, []string{"Personnel_Manager", "Director"})
}

func (s *AdmissionService) reviewableCorporations(db *gorm.DB, userID uint) ([]int64, error) {
	roles, err := s.roleRepo.GetUserRoleCodesTx(db, userID)
	if err != nil {
		return nil, err
	}
	if model.ContainsAnyRole(roles, model.RoleAdmin, model.RoleSuperAdmin) {
		return s.reviewCandidateCorporations(db)
	}
	return s.qualifyingRecruiterCorporations(db, userID)
}

// Count only applications the user can actually review, using the same local
// authority snapshots as the review endpoints rather than cached JWT roles.
func (s *AdmissionService) PendingReviewCount(userID uint) (int64, error) {
	scope, err := s.reviewableCorporations(global.DB, userID)
	if err != nil || len(scope) == 0 {
		return 0, err
	}
	// The reviewer's own pending application is not actionable by them.
	return s.repo.CountPendingInCorporations(global.DB, scope, userID)
}
