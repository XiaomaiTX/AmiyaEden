package service

import (
	"amiya-eden/global"
	"amiya-eden/internal/model"
	"amiya-eden/internal/repository"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"go.uber.org/zap"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// AlliancePAPService 联盟 PAP 业务逻辑层
type AlliancePAPService struct {
	repo     *repository.AlliancePAPRepository
	charRepo *repository.EveCharacterRepository
	userRepo *repository.UserRepository
	http     *http.Client
}

func NewAlliancePAPService() *AlliancePAPService {
	return &AlliancePAPService{
		repo:     repository.NewAlliancePAPRepository(),
		charRepo: repository.NewEveCharacterRepository(),
		userRepo: repository.NewUserRepository(),
		http:     &http.Client{Timeout: 30 * time.Second, Transport: newAlliancePAPTransport()},
	}
}

func (s *AlliancePAPService) GetMyPAPByUserID(userID uint, year, month int) (*AlliancePAPResult, error) {
	user, err := s.userRepo.GetByID(userID)
	if err != nil || user.PrimaryCharacterID == 0 {
		return nil, fmt.Errorf("未设置主人物")
	}
	char, err := s.charRepo.GetByCharacterID(user.PrimaryCharacterID)
	if err != nil {
		return nil, fmt.Errorf("主人物不存在")
	}
	return s.GetMyPAP(char.CharacterName, year, month)
}

func (s *AlliancePAPService) ImportAlliancePAPByPrimaryCharacter(year, month int, data *PAPImportInfo) error {
	char, err := s.charRepo.GetByCharacterName(data.PrimaryCharacterName)
	if err != nil {
		return fmt.Errorf("主人物不存在")
	}
	user, err := s.userRepo.GetByPrimaryCharacterID(char.CharacterID)
	if err != nil || user.PrimaryCharacterID == 0 {
		return fmt.Errorf("未设置主人物")
	}
	return s.ImportAlliancePAP(year, month, data, char)
}

// ─── 外部 API 响应结构 ───

type alliancePAPAPIResponse struct {
	Fleets         []alliancePAPFleet `json:"fleets"`
	MainCharacter  string             `json:"main_character"`
	Month          string             `json:"month"`
	Year           string             `json:"year"`
	Ranking        alliancePAPRanking `json:"ranking"`
	TotalPap       string             `json:"total_pap"`
	YearlyTotalPap string             `json:"yearly_total_pap"`
}

type alliancePAPFleet struct {
	Character struct {
		CharacterID   string `json:"character_id"`
		CharacterName string `json:"character_name"`
	} `json:"character"`
	EndAt   string `json:"end_at"`
	FleetID string `json:"fleet_id"`
	Level   string `json:"level"`
	Pap     string `json:"pap"`
	Ship    struct {
		GroupID   string `json:"group_id"`
		GroupName string `json:"group_name"`
		TypeID    string `json:"type_id"`
		TypeName  string `json:"type_name"`
	} `json:"ship"`
	StartAt string `json:"start_at"`
	Title   string `json:"title"`
}

type alliancePAPRanking struct {
	CalculatedAt      string `json:"calculated_at"`
	CorporationID     string `json:"corporation_id"`
	GlobalMonthlyRank int    `json:"global_monthly_rank"`
	GlobalYearlyRank  int    `json:"global_yearly_rank"`
	MonthlyRank       int    `json:"monthly_rank"`
	TotalGlobal       int    `json:"total_global"`
	TotalInCorp       int    `json:"total_in_corp"`
	YearlyRank        int    `json:"yearly_rank"`
}

const alliancePAPTimeLayout = "2006-01-02 15:04:05"

// CheckExternalConfig reports missing or invalid connection settings before a refresh starts.
func (s *AlliancePAPService) CheckExternalConfig() error {
	cfg := NewSysConfigService().GetAlliancePAPConfig()
	if strings.TrimSpace(cfg.BaseURL) == "" || strings.TrimSpace(cfg.APIKey) == "" {
		return fmt.Errorf("alliance_pap 配置不完整（base_url 或 api_key 为空）")
	}
	baseURL, err := alliancePAPBaseURL(cfg.BaseURL)
	if err != nil {
		return err
	}
	return alliancePAPAuthorityAllowed(baseURL)
}

const alliancePAPAPIPath = "/api/pap/main"

const alliancePAPDrainBodyBytes = 4096

func alliancePAPBaseURL(raw string) (*url.URL, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return nil, fmt.Errorf("alliance_pap base_url 非法：地址为空")
	}

	parsed, err := url.Parse(trimmed)
	if err != nil {
		return nil, fmt.Errorf("alliance_pap base_url 非法：地址无法解析（不回显配置值）")
	}
	if !parsed.IsAbs() || parsed.Opaque != "" {
		return nil, fmt.Errorf("alliance_pap base_url 非法：缺少绝对地址的 scheme")
	}
	if !strings.EqualFold(parsed.Scheme, "https") {
		return nil, fmt.Errorf("alliance_pap base_url 非法：scheme 必须是 https")
	}
	if parsed.Hostname() == "" {
		return nil, fmt.Errorf("alliance_pap base_url 非法：hostname 为空")
	}
	if parsed.User != nil {
		return nil, fmt.Errorf("alliance_pap base_url 非法：不得包含 userinfo")
	}
	if parsed.RawQuery != "" || parsed.ForceQuery {
		return nil, fmt.Errorf("alliance_pap base_url 非法：不得包含 query")
	}
	if parsed.Fragment != "" || parsed.RawFragment != "" {
		return nil, fmt.Errorf("alliance_pap base_url 非法：不得包含 fragment")
	}
	return parsed, nil
}

func alliancePAPRequestURL(base *url.URL, mainChar string, year, month int) *url.URL {
	reqURL := base.JoinPath(alliancePAPAPIPath)
	reqURL.RawQuery = "main_character=" + url.QueryEscape(mainChar) +
		"&year=" + strconv.Itoa(year) +
		"&month=" + strconv.Itoa(month)
	return reqURL
}

func alliancePAPAuthorityAllowed(base *url.URL) error {
	denied := fmt.Errorf("联盟 PAP 出网目标未列入安装白名单：alliance_pap.allowed_authorities（空列表即禁止任何出网，不回显目标地址）")

	if global.Config == nil {
		return denied
	}
	if !global.Config.AlliancePAP.AllowsAuthority(base.Hostname(), base.Port()) {
		return denied
	}
	return nil
}

func alliancePAPNoRedirectClient(shared *http.Client) *http.Client {
	safe := *shared
	safe.CheckRedirect = func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	}
	return &safe
}

func alliancePAPDrainBody(body io.Reader) {
	_, _ = io.Copy(io.Discard, io.LimitReader(body, alliancePAPDrainBodyBytes))
}

// FetchAndStore 拉取指定主人物某月的联盟 PAP 数据并入库
func (s *AlliancePAPService) FetchAndStore(mainChar string, year, month int) error {
	if err := s.CheckExternalConfig(); err != nil {
		return err
	}

	cfg := NewSysConfigService().GetAlliancePAPConfig()
	if cfg.BaseURL == "" || cfg.APIKey == "" {
		return fmt.Errorf("alliance_pap 配置不完整（base_url 或 api_key 为空）")
	}

	baseURL, err := alliancePAPBaseURL(cfg.BaseURL)
	if err != nil {
		return err
	}
	if err := alliancePAPAuthorityAllowed(baseURL); err != nil {
		return err
	}
	reqURL := alliancePAPRequestURL(baseURL, mainChar, year, month)

	req, err := http.NewRequest(http.MethodGet, reqURL.String(), nil)
	if err != nil {
		return fmt.Errorf("构建联盟 PAP 请求失败：请求构建阶段")
	}
	req.Header.Set("x-api-key", cfg.APIKey)
	req.Header.Set("User-Agent", "AmiyaEden/1.0")

	resp, err := alliancePAPNoRedirectClient(s.http).Do(req)
	if err != nil {
		return fmt.Errorf("请求联盟 PAP API 失败：传输阶段")
	}
	defer func() {
		_ = resp.Body.Close()
	}()

	if resp.StatusCode >= http.StatusMultipleChoices && resp.StatusCode < http.StatusBadRequest {
		alliancePAPDrainBody(resp.Body)
		return fmt.Errorf("联盟 PAP API 返回重定向状态 %d：不跟随重定向", resp.StatusCode)
	}
	if resp.StatusCode != http.StatusOK {
		alliancePAPDrainBody(resp.Body)
		return fmt.Errorf("联盟 PAP API 返回状态 %d", resp.StatusCode)
	}

	var apiResp alliancePAPAPIResponse
	if err := json.NewDecoder(resp.Body).Decode(&apiResp); err != nil {
		return fmt.Errorf("解析联盟 PAP 响应失败：响应解析阶段")
	}

	// 入库舰队明细
	for _, f := range apiResp.Fleets {
		pap, _ := strconv.ParseFloat(f.Pap, 64)

		startAt, _ := time.ParseInLocation(alliancePAPTimeLayout, f.StartAt, time.UTC)
		var endAt *time.Time
		if f.EndAt != "" {
			t, err := time.ParseInLocation(alliancePAPTimeLayout, f.EndAt, time.UTC)
			if err == nil {
				endAt = &t
			}
		}

		rec := &model.AlliancePAPRecord{
			MainCharacter: apiResp.MainCharacter,
			CharacterID:   f.Character.CharacterID,
			CharacterName: f.Character.CharacterName,
			FleetID:       f.FleetID,
			Year:          year,
			Month:         month,
			StartAt:       startAt,
			EndAt:         endAt,
			Title:         f.Title,
			Level:         f.Level,
			Pap:           pap,
			ShipGroupID:   f.Ship.GroupID,
			ShipGroupName: f.Ship.GroupName,
			ShipTypeID:    f.Ship.TypeID,
			ShipTypeName:  f.Ship.TypeName,
		}

		if err := s.repo.UpsertRecord(rec); err != nil {
			global.Logger.Warn("upsert alliance pap record 失败",
				zap.String("fleet_id", f.FleetID),
				zap.String("character_id", f.Character.CharacterID),
				zap.Error(err))
		}
	}

	// 解析汇总
	totalPap, _ := strconv.ParseFloat(apiResp.TotalPap, 64)
	yearlyTotalPap, _ := strconv.ParseFloat(apiResp.YearlyTotalPap, 64)

	corporationID := ""
	monthlyRank := 0
	yearlyRank := 0
	globalMonthlyRank := 0
	globalYearlyRank := 0
	totalInCorp := 0
	totalGlobal := 0
	// 默认使用当前时间
	var calculatedAt time.Time
	calculatedAt = time.Now()

	// Ranking不为空时才采用
	if apiResp.Ranking.CorporationID != "" {
		corporationID = apiResp.Ranking.CorporationID
		monthlyRank = apiResp.Ranking.MonthlyRank
		yearlyRank = apiResp.Ranking.YearlyRank
		globalMonthlyRank = apiResp.Ranking.GlobalMonthlyRank
		globalYearlyRank = apiResp.Ranking.GlobalYearlyRank
		totalInCorp = apiResp.Ranking.TotalInCorp
		totalGlobal = apiResp.Ranking.TotalGlobal
		if apiResp.Ranking.CalculatedAt != "" {
			calculatedAt, _ = time.ParseInLocation(alliancePAPTimeLayout, apiResp.Ranking.CalculatedAt, time.UTC)
		}
	}

	// API 未返回 corporation_id 时，从数据库人物表中查找
	if corporationID == "" {
		if char, err := s.charRepo.GetByCharacterName(mainChar); err == nil && char.CorporationID != 0 {
			corporationID = strconv.FormatInt(char.CorporationID, 10)
		}
	}

	summary := &model.AlliancePAPSummary{
		MainCharacter:     apiResp.MainCharacter,
		Year:              year,
		Month:             month,
		CorporationID:     corporationID,
		TotalPap:          totalPap,
		YearlyTotalPap:    yearlyTotalPap,
		MonthlyRank:       monthlyRank,
		YearlyRank:        yearlyRank,
		GlobalMonthlyRank: globalMonthlyRank,
		GlobalYearlyRank:  globalYearlyRank,
		TotalInCorp:       totalInCorp,
		TotalGlobal:       totalGlobal,
		CalculatedAt:      calculatedAt,
	}

	return s.repo.UpsertSummary(summary)
}

// FetchAllUsers 拉取系统中所有用户主人物的当前月 PAP 数据
func (s *AlliancePAPService) FetchAllUsers(year, month int) {
	if err := s.CheckExternalConfig(); err != nil {
		global.Logger.Info("跳过联盟 PAP 拉取", zap.Error(err))
		return
	}

	userIDs, err := s.userRepo.ListAllIDs()
	if err != nil {
		global.Logger.Error("获取用户列表失败", zap.Error(err))
		return
	}

	for _, uid := range userIDs {
		user, err := s.userRepo.GetByID(uid)
		if err != nil || user.PrimaryCharacterID == 0 {
			continue
		}

		char, err := s.charRepo.GetByCharacterID(user.PrimaryCharacterID)
		if err != nil || char.CharacterName == "" {
			continue
		}

		if err := s.FetchAndStore(char.CharacterName, year, month); err != nil {
			global.Logger.Warn("拉取联盟 PAP 失败",
				zap.String("main_char", char.CharacterName),
				zap.Error(err))
		}
	}
}

// ─── 修改接口 ───
// PAPImportInfo 导入 PAP 信息
type PAPImportInfo struct {
	PrimaryCharacterName string  `json:"primary_character_name" binding:"required"`
	MonthlyPAP           float64 `json:"monthly_pap" binding:"gte=0"`
	CalculatedAt         string  `json:"calculated_at" binding:"required"`
}

// ImportAlliancePAP 导入联盟 PAP 数据
func (s *AlliancePAPService) ImportAlliancePAP(year, month int, data *PAPImportInfo, mainChar *model.EveCharacter) error {
	existingSummary, err := s.repo.GetSummary(mainChar.CharacterName, year, month)
	if err != nil {
		existingSummary = nil
	}

	totalPap := data.MonthlyPAP
	yearlyTotalPap := data.MonthlyPAP
	monthlyRank := 1
	yearlyRank := 1
	globalMonthlyRank := 1
	globalYearlyRank := 1
	totalInCorp := 0
	totalGlobal := 0
	calculatedAt, err := time.ParseInLocation(alliancePAPTimeLayout, data.CalculatedAt, time.UTC)

	if err != nil {
		return err
	}

	if existingSummary != nil {
		delta := data.MonthlyPAP - existingSummary.TotalPap
		yearlyTotalPap = existingSummary.YearlyTotalPap + delta
		monthlyRank = existingSummary.MonthlyRank
		yearlyRank = existingSummary.YearlyRank
		globalMonthlyRank = existingSummary.GlobalMonthlyRank
		globalYearlyRank = existingSummary.GlobalYearlyRank
		totalInCorp = existingSummary.TotalInCorp
		totalGlobal = existingSummary.TotalGlobal
	}

	corporationID := strconv.FormatInt(mainChar.CorporationID, 10)

	summary := &model.AlliancePAPSummary{
		MainCharacter:     data.PrimaryCharacterName,
		Year:              year,
		Month:             month,
		CorporationID:     corporationID,
		TotalPap:          totalPap,
		YearlyTotalPap:    yearlyTotalPap,
		MonthlyRank:       monthlyRank,
		YearlyRank:        yearlyRank,
		GlobalMonthlyRank: globalMonthlyRank,
		GlobalYearlyRank:  globalYearlyRank,
		TotalInCorp:       totalInCorp,
		TotalGlobal:       totalGlobal,
		CalculatedAt:      calculatedAt,
	}

	if err := s.repo.UpsertSummary(summary); err != nil {
		global.Logger.Warn("upsert alliance pap summary 失败",
			zap.String("main_char", data.PrimaryCharacterName),
			zap.Error(err))
		return err
	}

	return nil
}

// ─── 查询接口 ───

// GetMyPAP 获取当前用户的联盟 PAP 数据
type AlliancePAPResult struct {
	Summary *model.AlliancePAPSummary `json:"summary"`
	Fleets  []model.AlliancePAPRecord `json:"fleets"`
}

func (s *AlliancePAPService) GetMyPAP(mainChar string, year, month int) (*AlliancePAPResult, error) {
	summary, err := s.repo.GetSummary(mainChar, year, month)
	if err != nil {
		// no data yet is ok
		summary = nil
	}
	records, err := s.repo.ListRecords(mainChar, year, month)
	if err != nil {
		return nil, err
	}
	return &AlliancePAPResult{Summary: summary, Fleets: records}, nil
}

// GetAllPAP 获取所有成员某月联盟 PAP 汇总（管理员）
func (s *AlliancePAPService) GetAllPAP(year, month int) ([]model.AlliancePAPSummary, error) {
	return s.repo.ListAllSummaries(year, month)
}

// GetAllPAPPaged 分页获取所有成员某月联盟 PAP 汇总（管理员）
// corporationIDs 非空时只返回这些军团的数据
func (s *AlliancePAPService) GetAllPAPPaged(year, month, page, pageSize int, corporationIDs []int64) ([]model.AlliancePAPSummary, int64, error) {
	normalizeLedgerPageRequest(&page, &pageSize)

	return s.repo.ListAllSummariesPaged(year, month, page, pageSize, corporationIDs)
}

// ─── 月度归档 ───

// SettleMonthResult 月度结算结果
type SettleMonthResult struct {
	Year  int `json:"year"`
	Month int `json:"month"`
}

// SettleMonth 归档某月的联盟 PAP 数据
func (s *AlliancePAPService) SettleMonth(year, month int, corporationIDs []int64) (*SettleMonthResult, error) {
	if corporationIDs != nil {
		return nil, fmt.Errorf("无权限执行整月归档：仅 super_admin 可归档全部军团")
	}
	if err := s.repo.MarkArchived(year, month); err != nil {
		return nil, fmt.Errorf("归档失败: %w", err)
	}
	return &SettleMonthResult{Year: year, Month: month}, nil
}

type alliancePAPAddressResolver func(ctx context.Context, host string) ([]netip.Addr, error)

type alliancePAPRawDialer func(ctx context.Context, network, addr string) (net.Conn, error)

var (
	errAlliancePAPDialNetwork      = errors.New("联盟 PAP 出网被拒绝：不支持的连接网络（只允许 tcp）")
	errAlliancePAPDialAddress      = errors.New("联盟 PAP 出网被拒绝：出网地址形式非法（不回显目标地址）")
	errAlliancePAPDialResolve      = errors.New("联盟 PAP 出网被拒绝：目标地址解析失败（不回显目标地址）")
	errAlliancePAPDialEmpty        = errors.New("联盟 PAP 出网被拒绝：目标地址解析结果为空")
	errAlliancePAPDialUnconfigured = errors.New("联盟 PAP 出网被拒绝：出站拨口未配置完整")
	errAlliancePAPDialPrivate      = errors.New("联盟 PAP 出网被拒绝：目标地址不是公网单播地址" +
		"（loopback、private、link-local、unspecified、multicast、CGNAT 及其 IPv4-mapped 形式一律拒绝）")
)

var (
	alliancePAPCGNATBlock        = netip.MustParsePrefix("100.64.0.0/10")
	alliancePAPIPv4EmbeddedBlock = netip.MustParsePrefix("::/96")
)

const (
	alliancePAPDialTimeout   = 30 * time.Second
	alliancePAPDialKeepAlive = 30 * time.Second
)

func alliancePAPResolveAddress(ctx context.Context, host string) ([]netip.Addr, error) {
	if addr, err := netip.ParseAddr(host); err == nil {
		return []netip.Addr{addr}, nil
	}
	return net.DefaultResolver.LookupNetIP(ctx, "ip", host)
}

func alliancePAPAddressRejected(addr netip.Addr) bool {
	if !addr.IsValid() || addr.Zone() != "" {
		return true
	}
	if addr.Is4In6() {
		return alliancePAPIPv4Rejected(addr.Unmap())
	}
	if addr.Is4() {
		return alliancePAPIPv4Rejected(addr)
	}
	if alliancePAPIPv4EmbeddedBlockContains(addr) {
		return true
	}
	return addr.IsLoopback() ||
		addr.IsPrivate() ||
		addr.IsLinkLocalUnicast() ||
		addr.IsUnspecified() ||
		addr.IsMulticast()
}

func alliancePAPIPv4Rejected(ip netip.Addr) bool {
	return ip.IsLoopback() ||
		ip.IsPrivate() ||
		ip.IsLinkLocalUnicast() ||
		ip.IsUnspecified() ||
		ip.IsMulticast() ||
		alliancePAPCGNATBlock.Contains(ip)
}

func alliancePAPIPv4EmbeddedBlockContains(addr netip.Addr) bool {
	return addr.Is6() && alliancePAPIPv4EmbeddedBlock.Contains(addr)
}

func alliancePAPSupportedNetwork(network string) bool {
	switch network {
	case "tcp", "tcp4", "tcp6":
		return true
	default:
		return false
	}
}

func alliancePAPPublicDialContext(resolve alliancePAPAddressResolver, rawDial alliancePAPRawDialer) func(ctx context.Context, network, addr string) (net.Conn, error) {
	return func(ctx context.Context, network, addr string) (net.Conn, error) {
		if !alliancePAPSupportedNetwork(network) {
			return nil, errAlliancePAPDialNetwork
		}
		if resolve == nil || rawDial == nil {
			return nil, errAlliancePAPDialUnconfigured
		}
		host, port, err := net.SplitHostPort(addr)
		if err != nil || host == "" || port == "" {
			return nil, errAlliancePAPDialAddress
		}

		addrs, err := resolve(ctx, host)
		if err != nil {
			return nil, errAlliancePAPDialResolve
		}
		if len(addrs) == 0 {
			return nil, errAlliancePAPDialEmpty
		}

		selected := addrs[0]
		for _, candidate := range addrs {
			if alliancePAPAddressRejected(candidate) {
				return nil, errAlliancePAPDialPrivate
			}
		}

		return rawDial(ctx, network, net.JoinHostPort(selected.Unmap().String(), port))
	}
}

func newAlliancePAPTransport() *http.Transport {
	dialer := &net.Dialer{Timeout: alliancePAPDialTimeout, KeepAlive: alliancePAPDialKeepAlive}

	return &http.Transport{
		DialContext: alliancePAPPublicDialContext(alliancePAPResolveAddress, dialer.DialContext),

		ForceAttemptHTTP2:     true,
		MaxIdleConns:          100,
		IdleConnTimeout:       90 * time.Second,
		TLSHandshakeTimeout:   10 * time.Second,
		ExpectContinueTimeout: 1 * time.Second,
	}
}
