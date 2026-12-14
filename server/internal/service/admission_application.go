package service

import (
	"amiya-eden/internal/model"
	"amiya-eden/internal/repository"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"gorm.io/gorm"
)

var (
	ErrAdmissionDenied                       = errors.New("admissions.errors.denied")
	ErrAdmissionInvalid                      = errors.New("admissions.errors.invalid")
	ErrAdmissionConflict                     = errors.New("admissions.errors.conflict")
	ErrAdmissionWalletDisabled               = errors.New("admissions.errors.walletDisabled")
	ErrAdmissionBlacklisted                  = errors.New("admissions.errors.blacklisted")
	ErrAdmissionInternal                     = errors.New("admissions.errors.internal")
	ErrAdmissionBlacklistSourceUnconfigured  = errors.New("admissions.errors.blacklistSourceUnconfigured")
	ErrAdmissionBlacklistSnapshotUnavailable = errors.New("admissions.errors.blacklistSnapshotUnavailable")
)

type AdmissionWriteInput struct {
	Kind                string  `json:"kind"`
	TargetCorporationID int64   `json:"target_corporation_id"`
	CharacterIDs        []int64 `json:"character_ids"`
	Note                string  `json:"note"`
	ExpectedVersion     uint    `json:"expected_version"`
}

type AdmissionBlacklistScreening string

const (
	AdmissionBlacklistScreeningAvailable   AdmissionBlacklistScreening = "available"
	AdmissionBlacklistScreeningUnavailable AdmissionBlacklistScreening = "unavailable"
)

type AdmissionDetail struct {
	Application *model.AdmissionApplication      `json:"application"`
	Evidence    []model.AdmissionEvidence        `json:"evidence"`
	Events      []model.AdmissionProcessingEvent `json:"events"`
	Salary      *model.AdmissionSalary           `json:"salary"`
	CanReview   bool                             `json:"can_review"`
	IsOwner     bool                             `json:"is_owner"`
	// Only for a pending application the reader can review; empty otherwise.
	BlacklistHits      []BlacklistHit              `json:"blacklist_hits"`
	BlacklistScreening AdmissionBlacklistScreening `json:"blacklist_screening,omitempty"`
}

// AdmissionListItem is a list row; Blacklisted is set only for pending rows of
// the review list.
type AdmissionListItem struct {
	model.AdmissionApplication
	Blacklisted        bool                        `json:"blacklisted"`
	BlacklistScreening AdmissionBlacklistScreening `json:"blacklist_screening,omitempty"`
}

func admissionWriteError(err error) error {
	if err == nil {
		return nil
	}
	if errors.Is(err, repository.ErrAdmissionVersionConflict) || errors.Is(err, gorm.ErrDuplicatedKey) {
		return ErrAdmissionConflict
	}
	if strings.Contains(err.Error(), "UNIQUE constraint failed: admission_") {
		return ErrAdmissionConflict
	}
	// PostgreSQL unique violations can be returned without GORM translation.
	var sqlState interface{ SQLState() string }
	if errors.As(err, &sqlState) && sqlState.SQLState() == "23505" {
		return ErrAdmissionConflict
	}
	for _, known := range []error{ErrAdmissionDenied, ErrAdmissionInvalid, ErrAdmissionConflict, ErrAdmissionEvidence, ErrAdmissionWalletDisabled, ErrAdmissionBlacklisted, ErrAdmissionBlacklistSourceUnconfigured, ErrAdmissionBlacklistSnapshotUnavailable} {
		if errors.Is(err, known) {
			return known
		}
	}
	return ErrAdmissionInternal
}

type blacklistEntriesFetcher func(tx *gorm.DB, characters, qqs, discords []string) ([]model.BlacklistEntry, error)

// blacklistHitsTxStrict runs the strict screening comparison. The returned
// screening state is empty when this install defines no blacklist source at
// all: the blacklist does not apply here, callers must allow the action and
// omit the screening field. A non-nil error only ever means "a source is
// configured but comparison cannot be trusted" (invalid configuration or no
// trusted mirror); callers must refuse the action and reads show unavailable.
func (s *AdmissionService) blacklistHitsTxStrict(tx *gorm.DB, apps []model.AdmissionApplication) (AdmissionBlacklistScreening, map[uint][]BlacklistHit, error) {
	fingerprint, configured, err := admissionBlacklistSourceFingerprint()
	if err != nil {
		return "", nil, err
	}
	if !configured {
		return "", nil, nil
	}
	hits, err := s.blacklistScreenTx(tx, apps, func(tx *gorm.DB, characters, qqs, discords []string) ([]model.BlacklistEntry, error) {
		entries, available, err := s.blacklistRepo.FindEntriesForSnapshotTx(tx, fingerprint, characters, qqs, discords)
		if err != nil {
			return nil, err
		}
		if !available {
			return nil, ErrAdmissionBlacklistSnapshotUnavailable
		}
		return entries, nil
	})
	if err != nil {
		return "", nil, err
	}
	return AdmissionBlacklistScreeningAvailable, hits, nil
}

func (s *AdmissionService) admissionReadScreeningTx(tx *gorm.DB, apps []model.AdmissionApplication) (AdmissionBlacklistScreening, map[uint][]BlacklistHit, error) {
	if len(apps) == 0 {
		return "", nil, nil
	}
	screening, hits, err := s.blacklistHitsTxStrict(tx, apps)
	switch {
	case err == nil:
		// Empty screening here means the source is not configured: omit the
		// field, there is nothing to verify against.
		return screening, hits, nil
	case errors.Is(err, ErrAdmissionBlacklistSourceUnconfigured), errors.Is(err, ErrAdmissionBlacklistSnapshotUnavailable):
		// A source is configured but broken or has no trusted mirror: the
		// blacklist does apply, verification is unavailable.
		return AdmissionBlacklistScreeningUnavailable, nil, nil
	default:
		return "", nil, err
	}
}

// admissionBlacklistSourceFingerprint reports the configured-source
// fingerprint. configured=false with a nil error means this install uses no
// blacklist; a non-nil error means the configuration is invalid.
func admissionBlacklistSourceFingerprint() (string, bool, error) {
	sheetURL, configured, err := blacklistSheetSourceURL("")
	if err != nil {
		return "", false, ErrAdmissionBlacklistSourceUnconfigured
	}
	if !configured {
		return "", false, nil
	}
	return blacklistSourceFingerprint(sheetURL), true, nil
}

func (s *AdmissionService) blacklistScreenTx(tx *gorm.DB, apps []model.AdmissionApplication, fetch blacklistEntriesFetcher) (map[uint][]BlacklistHit, error) {
	hits := map[uint][]BlacklistHit{}
	if len(apps) == 0 {
		return hits, nil
	}
	userIDs := make([]uint, 0, len(apps))
	for _, app := range apps {
		userIDs = append(userIDs, app.UserID)
	}
	slices.Sort(userIDs)
	userIDs = slices.Compact(userIDs)
	bound, err := s.repo.BoundCharacterIDsByUsersTx(tx, userIDs)
	if err != nil {
		return nil, err
	}
	contacts, err := s.repo.UserContactsTx(tx, userIDs)
	if err != nil {
		return nil, err
	}
	contactByUser := make(map[uint]repository.AdmissionUserContact, len(contacts))
	for _, contact := range contacts {
		contactByUser[contact.ID] = contact
	}
	subjects := make([]blacklistSubject, len(apps))
	for i, app := range apps {
		subject := blacklistSubject{}
		for _, character := range app.Characters {
			subject.addCharacter(character.CharacterID)
		}
		subject.addQQ(app.QQ)
		subject.addDiscord(app.DiscordID)
		// A deleted account keeps its character rows, but only the application
		// snapshot counts for it.
		if contact, ok := contactByUser[app.UserID]; ok {
			for _, id := range bound[app.UserID] {
				subject.addCharacter(id)
			}
			subject.addQQ(contact.QQ)
			subject.addDiscord(contact.DiscordID)
		}
		subjects[i] = subject
	}
	characters, qqs, discords := blacklistQueryValues(subjects)
	entries, err := fetch(tx, characters, qqs, discords)
	if err != nil {
		return nil, err
	}
	for i, app := range apps {
		if matched := matchBlacklist(entries, subjects[i]); len(matched) > 0 {
			hits[app.ID] = matched
		}
	}
	return hits, nil
}

func (s *AdmissionService) validateSubmission(tx *gorm.DB, userID uint, in AdmissionWriteInput) (*model.User, []model.AdmissionCharacter, error) {
	if utf8.RuneCountInString(strings.TrimSpace(in.Note)) > 2000 || (in.Kind != model.AdmissionKindAlt && strings.TrimSpace(in.Note) != "") {
		return nil, nil, ErrAdmissionInvalid
	}
	if (in.Kind != model.AdmissionKindNewMember && in.Kind != model.AdmissionKindAlt) || !admissionTargetOpen(in.TargetCorporationID) || len(in.CharacterIDs) == 0 || len(in.CharacterIDs) > 100 {
		return nil, nil, ErrAdmissionInvalid
	}
	user, err := s.repo.ApplicantTx(tx, userID)
	if err != nil {
		return nil, nil, err
	}
	if !user.ProfileComplete() {
		return nil, nil, ErrAdmissionInvalid
	}
	bound, err := s.repo.BoundCharactersTx(tx, userID)
	if err != nil {
		return nil, nil, err
	}
	member := hasAdmissionMemberCharacter(bound)
	if (in.Kind == model.AdmissionKindAlt) != member {
		return nil, nil, ErrAdmissionDenied
	}
	byID := make(map[int64]model.EveCharacter, len(bound))
	for _, char := range bound {
		byID[char.CharacterID] = char
	}
	seen := map[int64]bool{}
	chars := make([]model.AdmissionCharacter, 0, len(in.CharacterIDs))
	for _, id := range in.CharacterIDs {
		char, ok := byID[id]
		if !ok || seen[id] || char.CorporationID == in.TargetCorporationID {
			return nil, nil, ErrAdmissionInvalid
		}
		seen[id] = true
		chars = append(chars, model.AdmissionCharacter{CharacterID: id, CharacterName: char.CharacterName})
	}
	slices.SortFunc(chars, func(a, b model.AdmissionCharacter) int {
		if a.CharacterID < b.CharacterID {
			return -1
		}
		if a.CharacterID > b.CharacterID {
			return 1
		}
		return 0
	})
	return user, chars, nil
}

// Kinds outside `required` are accepted history and never block validation.
func (s *AdmissionService) saveEvidenceTx(tx *gorm.DB, app *model.AdmissionApplication, uploads map[string][]byte, required []string) error {
	if app.Kind == model.AdmissionKindAlt {
		if len(uploads) > 0 {
			return ErrAdmissionEvidence
		}
		return nil
	}
	if app.EvidenceExpiresAt != nil && !time.Now().UTC().Before(*app.EvidenceExpiresAt) {
		if err := s.repo.DeleteEvidenceTx(tx, app.ID); err != nil {
			return err
		}
	}
	for kind, data := range uploads {
		evidence, err := NormalizeAdmissionEvidence(kind, data)
		if err != nil {
			return err
		}
		evidence.ApplicationID = app.ID
		if err = s.repo.PutEvidenceTx(tx, evidence); err != nil {
			return err
		}
	}
	if len(required) == 0 {
		return nil
	}
	metadata, err := s.repo.EvidenceMetadata(tx, app.ID)
	if err != nil {
		return err
	}
	present := make(map[string]bool, len(metadata))
	for _, evidence := range metadata {
		present[evidence.Kind] = true
	}
	for _, kind := range required {
		if !present[kind] {
			return ErrAdmissionEvidence
		}
	}
	return nil
}

func (s *AdmissionService) recordAdmissionEvent(tx *gorm.DB, app *model.AdmissionApplication, actor *model.User, action, from, reason string) error {
	state := struct {
		*model.AdmissionApplication
		RequiredEvidence []string `json:"required_evidence"`
	}{app, ApplicationRequiredEvidence(app)}
	snapshot, err := json.Marshal(state)
	if err != nil {
		return err
	}
	event := &model.AdmissionProcessingEvent{ApplicationID: app.ID, Version: app.Version, ActorID: actor.ID, ActorName: actor.Nickname, Action: action, FromStatus: from, ToStatus: app.Status, Reason: reason, Snapshot: string(snapshot)}
	if err = s.repo.AddEventTx(tx, event); err != nil {
		return err
	}
	return NewAuditService().RecordRequiredEventTx(tx, AuditRecordInput{Category: "corporation_admissions", Action: action, ActorUserID: actor.ID, TargetUserID: app.UserID, ResourceType: "admission_application", ResourceID: fmt.Sprint(app.ID), Result: model.AuditResultSuccess, Details: map[string]any{"application": state, "reason": reason, "salary_ref": fmt.Sprintf("admission:%d", app.ID)}})
}

func (s *AdmissionService) Create(userID uint, in AdmissionWriteInput, uploads map[string][]byte) (*model.AdmissionApplication, error) {
	var app *model.AdmissionApplication
	err := s.repo.InTx(func(tx *gorm.DB) error {
		user, chars, err := s.validateSubmission(tx, userID, in)
		if err != nil {
			return err
		}
		app = &model.AdmissionApplication{UserID: userID, Kind: in.Kind, TargetCorporationID: in.TargetCorporationID, Status: model.AdmissionStatusPending, Version: 1, ApplicantName: user.Nickname, PrimaryCharacterID: user.PrimaryCharacterID, QQ: user.QQ, DiscordID: user.DiscordID, SubmittedAt: time.Now().UTC()}
		app.Note = strings.TrimSpace(in.Note)
		required, _ := admissionTargetRequirements(in.TargetCorporationID)
		if in.Kind == model.AdmissionKindAlt {
			required = nil
		}
		app.RequiredEvidenceJSON = encodeRequiredEvidence(required)
		if err = s.repo.CreateTx(tx, app); err != nil {
			return err
		}
		for i := range chars {
			chars[i].ApplicationID = app.ID
		}
		app.Characters = chars
		if err = s.repo.ReplaceCharactersTx(tx, app.ID, chars); err != nil {
			return err
		}
		if err = s.repo.ClaimCharactersTx(tx, app.ID, chars); err != nil {
			return err
		}
		if err = s.saveEvidenceTx(tx, app, uploads, required); err != nil {
			return err
		}
		return s.recordAdmissionEvent(tx, app, user, "create", "", "")
	})
	return app, admissionWriteError(err)
}

func (s *AdmissionService) Edit(userID, id uint, in AdmissionWriteInput, uploads map[string][]byte, resubmit bool) (*model.AdmissionApplication, error) {
	var app *model.AdmissionApplication
	err := s.repo.InTx(func(tx *gorm.DB) error {
		var err error
		app, err = s.repo.GetByID(tx, id, true)
		if err != nil {
			return ErrAdmissionDenied
		}
		if app.UserID != userID {
			return ErrAdmissionDenied
		}
		if in.ExpectedVersion == 0 || app.Version != in.ExpectedVersion {
			return ErrAdmissionConflict
		}
		if app.Status == model.AdmissionStatusInvited || (resubmit && app.Status != model.AdmissionStatusRejected) || in.Kind != app.Kind {
			return ErrAdmissionInvalid
		}
		user, chars, err := s.validateSubmission(tx, userID, in)
		if err != nil {
			return err
		}
		from := app.Status
		// Same-target edits keep the stored snapshot; only an explicit target
		// switch adopts the new target's requirements.
		required := ApplicationRequiredEvidence(app)
		if in.TargetCorporationID != app.TargetCorporationID {
			newRequired, open := admissionTargetRequirements(in.TargetCorporationID)
			if !open {
				return ErrAdmissionInvalid
			}
			if in.Kind == model.AdmissionKindAlt {
				newRequired = nil
			}
			required = newRequired
			app.RequiredEvidenceJSON = encodeRequiredEvidence(required)
		}
		if err = s.saveEvidenceTx(tx, app, uploads, required); err != nil {
			return err
		}
		if err = s.repo.ReleaseClaimsTx(tx, id); err != nil {
			return err
		}
		for i := range chars {
			chars[i].ApplicationID = id
		}
		app.Characters = chars
		if app.Status == model.AdmissionStatusPending || resubmit {
			if err = s.repo.ClaimCharactersTx(tx, id, chars); err != nil {
				return err
			}
		}
		if err = s.repo.ReplaceCharactersTx(tx, id, chars); err != nil {
			return err
		}
		app.TargetCorporationID = in.TargetCorporationID
		app.ApplicantName = user.Nickname
		app.PrimaryCharacterID = user.PrimaryCharacterID
		app.QQ = user.QQ
		app.DiscordID = user.DiscordID
		app.Note = strings.TrimSpace(in.Note)
		action := "edit"
		if resubmit {
			action = "resubmit"
			app.Status = model.AdmissionStatusPending
			app.HandledBy = nil
			app.HandlerName = ""
			app.ClosedAt = nil
			app.EvidenceExpiresAt = nil
			app.RejectionReason = ""
			app.SubmittedAt = time.Now().UTC()
		}
		app.Version++
		if err = s.repo.UpdateTx(tx, app, in.ExpectedVersion); err != nil {
			return err
		}
		return s.recordAdmissionEvent(tx, app, user, action, from, "")
	})
	return app, admissionWriteError(err)
}

func (s *AdmissionService) List(userID uint, reviewer bool, status, kind string, target int64, page, size int) ([]AdmissionListItem, int64, error) {
	if kind != "" && kind != model.AdmissionKindNewMember && kind != model.AdmissionKindAlt {
		return nil, 0, ErrAdmissionInvalid
	}
	filter := repository.AdmissionListFilter{UserID: userID, TargetCorporationID: target, Kind: kind}
	switch status {
	case "", model.AdmissionStatusPending, model.AdmissionStatusInvited, model.AdmissionStatusRejected:
		if status != "" {
			filter.Statuses = []string{status}
		}
	case "processed":
		filter.Statuses = []string{model.AdmissionStatusInvited, model.AdmissionStatusRejected}
	default:
		return nil, 0, ErrAdmissionInvalid
	}
	var list []AdmissionListItem
	var total int64
	err := s.repo.InTx(func(tx *gorm.DB) error {
		if reviewer {
			scope, err := s.reviewableCorporations(tx, userID)
			if err != nil {
				return err
			}
			if len(scope) == 0 {
				return ErrAdmissionDenied
			}
			filter.UserID = 0
			filter.CorporationIDs = scope
		}
		apps, count, err := s.repo.List(tx, filter, normalizePage(page), normalizeLedgerPageSize(size))
		if err != nil {
			return err
		}
		total = count
		// Only pending rows the reader may review are screened, as in detailTx.
		screened := make([]model.AdmissionApplication, 0, len(apps))
		eligible := func(app model.AdmissionApplication) bool {
			return reviewer && app.Status == model.AdmissionStatusPending && app.UserID != userID
		}
		for _, app := range apps {
			if eligible(app) {
				screened = append(screened, app)
			}
		}
		screening, hits, err := s.admissionReadScreeningTx(tx, screened)
		if err != nil {
			return err
		}
		list = make([]AdmissionListItem, len(apps))
		for i, app := range apps {
			list[i] = AdmissionListItem{AdmissionApplication: app}
			if eligible(app) {
				list[i].BlacklistScreening = screening
				list[i].Blacklisted = len(hits[app.ID]) > 0
			}
		}
		return nil
	})
	return list, total, admissionWriteError(err)
}

func (s *AdmissionService) authorizedApplication(db *gorm.DB, userID, id uint) (*model.AdmissionApplication, bool, error) {
	app, err := s.repo.ReadByIDTx(db, id)
	if err != nil {
		return nil, false, ErrAdmissionDenied
	}
	scope, err := s.reviewableCorporations(db, userID)
	if err != nil {
		return nil, false, ErrAdmissionInternal
	}
	isOwner := app.UserID == userID
	if !isOwner && !slices.Contains(scope, app.TargetCorporationID) {
		return nil, false, ErrAdmissionDenied
	}
	// Owners never review their own application: processing pays the reviewer.
	return app, !isOwner, nil
}

func (s *AdmissionService) Detail(userID, id uint) (*AdmissionDetail, error) {
	var detail *AdmissionDetail
	err := s.repo.InTx(func(tx *gorm.DB) error {
		var err error
		detail, err = s.detailTx(tx, userID, id)
		return err
	})
	return detail, admissionWriteError(err)
}

func (s *AdmissionService) detailTx(tx *gorm.DB, userID, id uint) (*AdmissionDetail, error) {
	app, canReview, err := s.authorizedApplication(tx, userID, id)
	if err != nil {
		return nil, err
	}
	app.Characters, err = s.repo.Characters(tx, id)
	if err != nil {
		return nil, ErrAdmissionInternal
	}
	events, err := s.repo.Events(tx, id)
	if err != nil {
		return nil, ErrAdmissionInternal
	}
	evidence := []model.AdmissionEvidence{}
	if app.EvidenceExpiresAt == nil || time.Now().UTC().Before(*app.EvidenceExpiresAt) {
		evidence, err = s.repo.EvidenceMetadata(tx, id)
		if err != nil {
			return nil, ErrAdmissionInternal
		}
	}
	salary, err := s.repo.Salary(tx, id)
	if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, ErrAdmissionInternal
	}
	if errors.Is(err, gorm.ErrRecordNotFound) {
		salary = nil
	}
	detail := &AdmissionDetail{Application: app, Evidence: evidence, Events: events, Salary: salary, CanReview: canReview, IsOwner: app.UserID == userID, BlacklistHits: []BlacklistHit{}}
	if canReview && app.Status == model.AdmissionStatusPending {
		screening, found, err := s.admissionReadScreeningTx(tx, []model.AdmissionApplication{*app})
		if err != nil {
			return nil, err
		}
		detail.BlacklistScreening = screening
		if found[app.ID] != nil {
			detail.BlacklistHits = found[app.ID]
		}
	}
	return detail, nil
}

func (s *AdmissionService) Evidence(userID, id uint, kind string) (*model.AdmissionEvidence, error) {
	var evidence *model.AdmissionEvidence
	err := s.repo.InTx(func(tx *gorm.DB) error {
		var err error
		evidence, err = s.evidenceTx(tx, userID, id, kind)
		return err
	})
	return evidence, admissionWriteError(err)
}

func (s *AdmissionService) evidenceTx(tx *gorm.DB, userID, id uint, kind string) (*model.AdmissionEvidence, error) {
	app, _, err := s.authorizedApplication(tx, userID, id)
	if err != nil {
		return nil, err
	}
	if app.EvidenceExpiresAt != nil && !time.Now().UTC().Before(*app.EvidenceExpiresAt) {
		return nil, ErrAdmissionEvidence
	}
	evidence, err := s.repo.Evidence(tx, id, kind)
	if err != nil {
		return nil, ErrAdmissionEvidence
	}
	return evidence, nil
}

func (s *AdmissionService) Process(actorID, id, version uint, invited bool, reason string) (*model.AdmissionApplication, error) {
	var app *model.AdmissionApplication
	reason = strings.TrimSpace(reason)
	if !invited && (reason == "" || len(reason) > 4000) {
		return nil, ErrAdmissionInvalid
	}
	err := s.repo.InTx(func(tx *gorm.DB) error {
		var err error
		app, err = s.repo.GetByID(tx, id, true)
		if err != nil {
			return ErrAdmissionDenied
		}
		scope, err := s.reviewableCorporations(tx, actorID)
		if err != nil {
			return err
		}
		if app.UserID == actorID || !slices.Contains(scope, app.TargetCorporationID) {
			return ErrAdmissionDenied
		}
		if version == 0 || app.Version != version {
			return ErrAdmissionConflict
		}
		if app.Status != model.AdmissionStatusPending {
			return ErrAdmissionConflict
		}
		actor, err := s.repo.ApplicantTx(tx, actorID)
		if err != nil {
			return err
		}
		bound, err := s.repo.BoundCharactersTx(tx, app.UserID)
		if err != nil {
			return err
		}
		app.Characters, err = s.repo.Characters(tx, id)
		if err != nil {
			return err
		}
		for _, selected := range app.Characters {
			if !slices.ContainsFunc(bound, func(c model.EveCharacter) bool { return c.CharacterID == selected.CharacterID }) {
				return ErrAdmissionInvalid
			}
		}
		// Re-check here: the blacklist may have been refreshed after the reviewer
		// loaded the page. Reject stays available for blacklisted applicants.
		// No screening applies when this install configures no blacklist source;
		// a broken configuration or a missing trusted mirror still refuses.
		if invited {
			screening, hits, err := s.blacklistHitsTxStrict(tx, []model.AdmissionApplication{*app})
			if err != nil {
				return err
			}
			if screening == AdmissionBlacklistScreeningAvailable && len(hits) > 0 {
				return ErrAdmissionBlacklisted
			}
		}
		now := time.Now().UTC()
		deadline := admissionEvidenceDeadline(now)
		app.HandledBy = &actorID
		app.HandlerName = actor.Nickname
		app.ClosedAt = &now
		app.EvidenceExpiresAt = &deadline
		app.Version++
		app.RejectionReason = reason
		action := "reject"
		app.Status = model.AdmissionStatusRejected
		if invited {
			action = "invited"
			app.Status = model.AdmissionStatusInvited
			app.RejectionReason = ""
		}
		// 招新工资只奖励新成员入团；邀请现有成员的小号不计薪，也不受钱包能力开关限制。
		if invited && app.Kind == model.AdmissionKindNewMember {
			refID := fmt.Sprintf("admission:%d", id)
			amount, configured, salaryErr := recruitmentSalaryAmountTx(tx)
			if salaryErr != nil {
				return salaryErr
			}
			if configured && amount > 0 {
				if err = NewSysWalletService().ApplyWalletDeltaByOperatorTx(tx, actorID, actorID, amount, "军团申请 #"+fmt.Sprint(id), model.WalletRefInvitationSalary, refID); err != nil {
					if errors.Is(err, ErrWalletCapabilityDisabled) {
						return ErrAdmissionWalletDisabled
					}
					return err
				}
				transaction, err := s.repo.SalaryTransactionTx(tx, actorID, refID)
				if err != nil {
					return err
				}
				if err = s.repo.AddSalaryTx(tx, &model.AdmissionSalary{ApplicationID: id, UserID: actorID, Amount: amount, WalletTransactionID: transaction.ID}); err != nil {
					return err
				}
			}
		}
		if err = s.repo.UpdateTx(tx, app, version); err != nil {
			return err
		}
		if err = s.repo.ReleaseClaimsTx(tx, id); err != nil {
			return err
		}
		return s.recordAdmissionEvent(tx, app, actor, action, model.AdmissionStatusPending, reason)
	})
	return app, admissionWriteError(err)
}

func (s *AdmissionService) CleanupEvidence(now time.Time) (int, error) {
	total := 0
	for {
		count := 0
		err := s.repo.InTx(func(tx *gorm.DB) error {
			apps, err := s.repo.ExpiredWithEvidenceTx(tx, now.UTC(), 100)
			if err != nil {
				return err
			}
			for _, app := range apps {
				if err = s.repo.DeleteEvidenceTx(tx, app.ID); err != nil {
					return err
				}
				count++
			}
			return nil
		})
		if err != nil {
			return total, err
		}
		total += count
		if count < 100 {
			return total, nil
		}
	}
}
