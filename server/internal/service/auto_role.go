package service

import (
	"amiya-eden/global"
	"amiya-eden/internal/model"
	"amiya-eden/internal/repository"
	"amiya-eden/internal/utils"
	"context"
	"errors"
	"fmt"
	"strconv"

	"go.uber.org/zap"
)

// AutoRoleService ESI 自动权限映射服务
type AutoRoleService struct {
	autoRoleRepo *repository.AutoRoleRepository
	roleRepo     *repository.RoleRepository
	charRepo     *repository.EveCharacterRepository
	userRepo     *repository.UserRepository
	roleSvc      *RoleService
	auditSvc     *AuditService
	nameResolver *EntityNameResolver
}

type CorpTitleInfo = repository.CorpTitleInfo

func NewAutoRoleService() *AutoRoleService {
	return &AutoRoleService{
		autoRoleRepo: repository.NewAutoRoleRepository(),
		roleRepo:     repository.NewRoleRepository(),
		charRepo:     repository.NewEveCharacterRepository(),
		userRepo:     repository.NewUserRepository(),
		roleSvc:      NewRoleService(),
		auditSvc:     NewAuditService(),
		nameResolver: NewEntityNameResolver(),
	}
}

// ─── ESI Role Mapping CRUD ───

// ListEsiRoleMappings 获取所有 ESI 职权映射（带职权信息）
func (s *AutoRoleService) ListEsiRoleMappings() ([]model.EsiRoleMapping, error) {
	mappings, err := s.autoRoleRepo.ListEsiRoleMappings()
	if err != nil {
		return nil, fmt.Errorf("list ESI role mappings: %w", err)
	}
	return withRoleMappingNames(mappings), nil
}

// CreateEsiRoleMapping 创建 ESI 职权映射
func (s *AutoRoleService) CreateEsiRoleMapping(esiRole string, roleCode string) (*model.EsiRoleMapping, error) {
	if !isValidEsiRole(esiRole) {
		return nil, errors.New("无效的 ESI 军团职权名")
	}
	if !model.IsValidRoleCode(roleCode) {
		return nil, errors.New("未知的系统职权编码")
	}
	if roleCode == model.RoleSuperAdmin {
		return nil, errors.New("不可映射到超级管理员")
	}
	if roleCode == model.RoleRecruiter {
		return nil, errors.New("recruiter is derived from corporation recruitment authority")
	}

	mapping := &model.EsiRoleMapping{
		EsiRole:  esiRole,
		RoleCode: roleCode,
	}
	if err := s.autoRoleRepo.CreateEsiRoleMapping(mapping); err != nil {
		return nil, fmt.Errorf("create ESI role mapping: %w", err)
	}
	if def, ok := model.GetRoleDefinition(roleCode); ok {
		mapping.RoleName = def.Name
	}
	return mapping, nil
}

// CreateEsiRoleMappingByOperator 创建 ESI 职权映射，并记录审计事件。
func (s *AutoRoleService) CreateEsiRoleMappingByOperator(esiRole string, roleCode string, operatorID uint) (*model.EsiRoleMapping, error) {
	mapping, err := s.CreateEsiRoleMapping(esiRole, roleCode)
	if err != nil {
		return nil, err
	}
	if s.auditSvc != nil {
		_ = s.auditSvc.RecordEvent(context.Background(), AuditRecordInput{
			Category:     "permission",
			Action:       "esi_role_mapping_create",
			ActorUserID:  operatorID,
			ResourceType: "esi_role_mapping",
			ResourceID:   strconv.FormatUint(uint64(mapping.ID), 10),
			Result:       model.AuditResultSuccess,
			Details: map[string]any{
				"esi_role":  mapping.EsiRole,
				"role_code": mapping.RoleCode,
			},
		})
	}
	return mapping, nil
}

// DeleteEsiRoleMapping 删除 ESI 职权映射
func (s *AutoRoleService) DeleteEsiRoleMapping(id uint) error {
	return s.autoRoleRepo.DeleteEsiRoleMapping(id)
}

// DeleteEsiRoleMappingByOperator 删除 ESI 职权映射，并记录审计事件。
func (s *AutoRoleService) DeleteEsiRoleMappingByOperator(id uint, operatorID uint) error {
	existing, err := s.autoRoleRepo.GetEsiRoleMappingByID(id)
	if err != nil {
		return err
	}
	if err := s.autoRoleRepo.DeleteEsiRoleMapping(id); err != nil {
		return err
	}
	if s.auditSvc != nil {
		_ = s.auditSvc.RecordEvent(context.Background(), AuditRecordInput{
			Category:     "permission",
			Action:       "esi_role_mapping_delete",
			ActorUserID:  operatorID,
			ResourceType: "esi_role_mapping",
			ResourceID:   strconv.FormatUint(uint64(existing.ID), 10),
			Result:       model.AuditResultSuccess,
			Details: map[string]any{
				"esi_role":  existing.EsiRole,
				"role_code": existing.RoleCode,
			},
		})
	}
	return nil
}

// GetAllEsiRoles 获取所有 ESI 军团职权名列表（供前端选择）
func (s *AutoRoleService) GetAllEsiRoles() []string {
	return model.AllEsiCorpRoles
}

// ─── ESI Title Mapping CRUD ───

// ListEsiTitleMappings 获取所有 ESI 头衔映射（带职权信息）
func (s *AutoRoleService) ListEsiTitleMappings() ([]model.EsiTitleMapping, error) {
	mappings, err := s.autoRoleRepo.ListEsiTitleMappings()
	if err != nil {
		return nil, fmt.Errorf("list ESI title mappings: %w", err)
	}
	return withTitleMappingNames(mappings), nil
}

// ListCorpTitles 获取数据库中所有去重的军团头衔（用于前端下拉选择）
func (s *AutoRoleService) ListCorpTitles(ctx context.Context) ([]CorpTitleInfo, error) {
	titles, err := s.autoRoleRepo.ListDistinctCorpTitles()
	if err != nil {
		return nil, fmt.Errorf("list distinct corp titles: %w", err)
	}

	corpNames, err := s.fetchCorporationNames(ctx, titles)
	if err != nil {
		global.Logger.Warn("[AutoRole] Failed to fetch corporation names from ESI",
			zap.Error(err),
		)
	} else {
		for i := range titles {
			if name, ok := corpNames[titles[i].CorporationID]; ok {
				titles[i].CorporationName = name
			}
		}
	}

	return titles, nil
}

func (s *AutoRoleService) fetchCorporationNames(ctx context.Context, titles []repository.CorpTitleInfo) (map[int64]string, error) {
	corpIDSet := make(map[int64]struct{})
	for _, t := range titles {
		if t.CorporationID > 0 {
			corpIDSet[t.CorporationID] = struct{}{}
		}
	}
	if len(corpIDSet) == 0 {
		return nil, nil
	}

	corpIDs := make([]int64, 0, len(corpIDSet))
	for id := range corpIDSet {
		corpIDs = append(corpIDs, id)
	}

	if s.nameResolver == nil {
		s.nameResolver = NewEntityNameResolver()
	}
	resolved := s.nameResolver.Resolve(ctx, corpIDs)
	nameMap := make(map[int64]string, len(resolved.Names))
	for id, name := range resolved.Names {
		nameMap[id] = name
	}
	if len(resolved.Miss) > 0 {
		return nameMap, fmt.Errorf("resolve corporation names: %d misses", len(resolved.Miss))
	}
	return nameMap, nil
}

// CreateEsiTitleMapping 创建 ESI 头衔映射
func (s *AutoRoleService) CreateEsiTitleMapping(corpID int64, titleID int, titleName string, roleCode string) (*model.EsiTitleMapping, error) {
	if roleCode == model.RoleRecruiter {
		return nil, errors.New("recruiter is derived from corporation recruitment authority")
	}
	if !model.IsValidRoleCode(roleCode) {
		return nil, errors.New("未知的系统职权编码")
	}
	if roleCode == model.RoleSuperAdmin {
		return nil, errors.New("不可映射到超级管理员")
	}

	mapping := &model.EsiTitleMapping{
		CorporationID: corpID,
		TitleID:       titleID,
		TitleName:     titleName,
		RoleCode:      roleCode,
	}
	if err := s.autoRoleRepo.CreateEsiTitleMapping(mapping); err != nil {
		return nil, fmt.Errorf("create ESI title mapping: %w", err)
	}
	if def, ok := model.GetRoleDefinition(roleCode); ok {
		mapping.RoleName = def.Name
	}
	return mapping, nil
}

// CreateEsiTitleMappingByOperator 创建 ESI 头衔映射，并记录审计事件。
func (s *AutoRoleService) CreateEsiTitleMappingByOperator(corpID int64, titleID int, titleName string, roleCode string, operatorID uint) (*model.EsiTitleMapping, error) {
	mapping, err := s.CreateEsiTitleMapping(corpID, titleID, titleName, roleCode)
	if err != nil {
		return nil, err
	}
	if s.auditSvc != nil {
		_ = s.auditSvc.RecordEvent(context.Background(), AuditRecordInput{
			Category:     "permission",
			Action:       "esi_title_mapping_create",
			ActorUserID:  operatorID,
			ResourceType: "esi_title_mapping",
			ResourceID:   strconv.FormatUint(uint64(mapping.ID), 10),
			Result:       model.AuditResultSuccess,
			Details: map[string]any{
				"corporation_id": mapping.CorporationID,
				"title_id":       mapping.TitleID,
				"title_name":     mapping.TitleName,
				"role_code":      mapping.RoleCode,
			},
		})
	}
	return mapping, nil
}

// DeleteEsiTitleMapping 删除 ESI 头衔映射
func (s *AutoRoleService) DeleteEsiTitleMapping(id uint) error {
	return s.autoRoleRepo.DeleteEsiTitleMapping(id)
}

// DeleteEsiTitleMappingByOperator 删除 ESI 头衔映射，并记录审计事件。
func (s *AutoRoleService) DeleteEsiTitleMappingByOperator(id uint, operatorID uint) error {
	existing, err := s.autoRoleRepo.GetEsiTitleMappingByID(id)
	if err != nil {
		return err
	}
	if err := s.autoRoleRepo.DeleteEsiTitleMapping(id); err != nil {
		return err
	}
	if s.auditSvc != nil {
		_ = s.auditSvc.RecordEvent(context.Background(), AuditRecordInput{
			Category:     "permission",
			Action:       "esi_title_mapping_delete",
			ActorUserID:  operatorID,
			ResourceType: "esi_title_mapping",
			ResourceID:   strconv.FormatUint(uint64(existing.ID), 10),
			Result:       model.AuditResultSuccess,
			Details: map[string]any{
				"corporation_id": existing.CorporationID,
				"title_id":       existing.TitleID,
				"title_name":     existing.TitleName,
				"role_code":      existing.RoleCode,
			},
		})
	}
	return nil
}

// ─── 自动权限同步 ───

// SyncUserAutoRoles 根据 ESI 军团职权 + 头衔，自动同步用户的系统职权
func (s *AutoRoleService) SyncUserAutoRoles(ctx context.Context, userID uint) error {
	if err := s.SyncRecruiterRole(ctx, userID); err != nil {
		return err
	}
	currentCodes, err := s.roleRepo.GetUserRoleCodes(userID)
	if err != nil {
		return fmt.Errorf("get role codes for user %d: %w", userID, err)
	}
	if model.ContainsAnyRole(currentCodes, model.RoleSuperAdmin) {
		return nil
	}

	chars, err := s.charRepo.ListByUserID(userID)
	if err != nil {
		return fmt.Errorf("list characters for user %d: %w", userID, err)
	}
	if len(chars) == 0 {
		return nil
	}

	provider, identityErr := global.OrganizationIdentity()
	if identityErr != nil {
		return fmt.Errorf("sync auto roles for user %d: %w", userID, identityErr)
	}

	allowCorps, err := utils.LoadAllowCorporationsForPrimary(provider.PrimaryCorporationID())
	if err != nil {
		if errors.Is(err, utils.ErrAllowCorporationsConfigInvalid) {
			return fmt.Errorf("sync auto roles for user %d: %w", userID, utils.ErrAllowCorporationsConfigInvalid)
		}
		return fmt.Errorf("sync auto roles for user %d: %w", userID, err)
	}

	allowCorpSet := make(map[int64]struct{}, len(allowCorps))
	for _, id := range allowCorps {
		allowCorpSet[id] = struct{}{}
	}

	autoRoleCodes := make(map[string]struct{})
	shouldPromoteGuestToUser := shouldAutoPromoteGuestToUser(currentCodes, chars, allowCorpSet)
	if shouldPromoteGuestToUser {
		autoRoleCodes[model.RoleUser] = struct{}{}
	}

	// Collect ESI corp roles from allowed corporations
	allEsiRoles := make(map[string]struct{})
	for _, char := range chars {
		if !isAllowedCorporation(char.CorporationID, allowCorpSet) {
			continue
		}
		corpRoles, err := s.autoRoleRepo.ListCharacterCorpRoles(char.CharacterID)
		if err != nil {
			global.Logger.Warn("[AutoRole] 查询人物军团职权失败",
				zap.Int64("character_id", char.CharacterID),
				zap.Error(err))
			continue
		}
		for _, r := range corpRoles {
			allEsiRoles[r] = struct{}{}
		}
	}

	// ESI role mappings
	if len(allEsiRoles) > 0 {
		esiRoleNames := make([]string, 0, len(allEsiRoles))
		for r := range allEsiRoles {
			esiRoleNames = append(esiRoleNames, r)
		}
		mappings, err := s.autoRoleRepo.GetEsiRoleMappingsByEsiRoles(esiRoleNames)
		if err != nil {
			global.Logger.Warn("[AutoRole] 查询 ESI 职权映射失败", zap.Error(err))
		} else {
			for _, m := range mappings {
				if m.RoleCode == model.RoleRecruiter {
					continue
				}
				autoRoleCodes[m.RoleCode] = struct{}{}
			}
		}
	}

	// ESI title mappings
	for _, char := range chars {
		if !isAllowedCorporation(char.CorporationID, allowCorpSet) {
			continue
		}
		titles, err := s.autoRoleRepo.ListCharacterTitles(char.CharacterID)
		if err != nil {
			global.Logger.Warn("[AutoRole] 查询人物头衔失败",
				zap.Int64("character_id", char.CharacterID),
				zap.Error(err))
			continue
		}
		if len(titles) == 0 {
			continue
		}
		titleIDs := make([]int, 0, len(titles))
		for _, t := range titles {
			titleIDs = append(titleIDs, t.TitleID)
		}
		titleMappings, err := s.autoRoleRepo.GetEsiTitleMappingsByCorpAndTitles(char.CorporationID, titleIDs)
		if err != nil {
			continue
		}
		for _, m := range titleMappings {
			if m.RoleCode == model.RoleRecruiter {
				continue
			}
			autoRoleCodes[m.RoleCode] = struct{}{}
		}
	}

	// Merge: keep existing roles, add auto-mapped roles
	existingSet := make(map[string]struct{}, len(currentCodes))
	for _, code := range currentCodes {
		existingSet[code] = struct{}{}
	}

	var toAdd []string
	for code := range autoRoleCodes {
		if _, exists := existingSet[code]; !exists {
			toAdd = append(toAdd, code)
		}
	}

	if len(toAdd) > 0 {
		for _, code := range toAdd {
			if err := s.roleRepo.AddUserRole(userID, code); err != nil {
				global.Logger.Warn("[AutoRole] 添加自动职权失败",
					zap.Uint("user_id", userID),
					zap.String("role_code", code),
					zap.Error(err))
			}
		}
		if shouldPromoteGuestToUser {
			if err := s.roleRepo.RemoveUserRole(userID, model.RoleGuest); err != nil {
				global.Logger.Warn("[AutoRole] 移除 guest 职权失败",
					zap.Uint("user_id", userID),
					zap.Error(err))
			}
		}
		s.roleSvc.InvalidateUserCache(ctx, userID)
		s.roleSvc.SyncUserPrimaryRole(userID)
		NotifyMumbleIdentityChanged(ctx, userID)
		global.Logger.Info("[AutoRole] 用户自动职权已更新",
			zap.Uint("user_id", userID),
			zap.Int("added", len(toAdd)))
	}

	return nil
}

// SyncAllUsersAutoRoles 同步所有用户的自动权限（供定时任务调用）
func (s *AutoRoleService) SyncAllUsersAutoRoles(ctx context.Context) {
	ids, err := s.userRepo.ListAllIDs()
	if err != nil {
		global.Logger.Error("[AutoRole] 查询用户 ID 列表失败", zap.Error(err))
		return
	}

	global.Logger.Info("[AutoRole] 开始自动权限同步", zap.Int("users", len(ids)))
	for _, uid := range ids {
		if err := s.SyncUserAutoRoles(ctx, uid); err != nil {
			global.Logger.Warn("[AutoRole] 同步失败",
				zap.Uint("user_id", uid),
				zap.Error(err))
		}
	}
	global.Logger.Info("[AutoRole] 自动权限同步完成")
}

// ─── 内部辅助 ───

func withRoleMappingNames(mappings []model.EsiRoleMapping) []model.EsiRoleMapping {
	result := make([]model.EsiRoleMapping, len(mappings))
	for i, m := range mappings {
		if def, ok := model.GetRoleDefinition(m.RoleCode); ok {
			m.RoleName = def.Name
		}
		result[i] = m
	}
	return result
}

func withTitleMappingNames(mappings []model.EsiTitleMapping) []model.EsiTitleMapping {
	result := make([]model.EsiTitleMapping, len(mappings))
	for i, m := range mappings {
		if def, ok := model.GetRoleDefinition(m.RoleCode); ok {
			m.RoleName = def.Name
		}
		result[i] = m
	}
	return result
}

func isValidEsiRole(name string) bool {
	for _, r := range model.AllEsiCorpRoles {
		if r == name {
			return true
		}
	}
	return false
}
