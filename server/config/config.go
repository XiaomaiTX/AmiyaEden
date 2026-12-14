package config

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"math"
	"net"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
)

const (
	DefaultESIBaseURL      = "https://esi.evetech.net"
	DefaultESIAPIPrefix    = "/latest"
	DefaultSSOAuthorizeURL = "https://login.eveonline.com/v2/oauth/authorize"
	DefaultSSOTokenURL     = "https://login.eveonline.com/v2/oauth/token"
)

// Config 全局配置根结构
type Config struct {
	Server           ServerConfig        `mapstructure:"server"`
	Database         DatabaseConfig      `mapstructure:"database"`
	BusinessTimeZone string              `mapstructure:"business_timezone"`
	Log              LogConfig           `mapstructure:"log"`
	JWT              JWTConfig           `mapstructure:"jwt"`
	Redis            RedisConfig         `mapstructure:"redis"`
	EveSSO           EveSSOConfig        `mapstructure:"eve_sso"`
	App              AppConfig           `mapstructure:"app"`
	Currency         CurrencyConfig      `mapstructure:"currency"`
	AlliancePAP      AlliancePAPConfig   `mapstructure:"alliance_pap"`
	Blacklist        BlacklistConfig     `mapstructure:"blacklist"`
	Organization     *OrganizationConfig `mapstructure:"organization"`
}

// ServerConfig HTTP 服务配置
type ServerConfig struct {
	Port        string   `mapstructure:"port"`
	Mode        string   `mapstructure:"mode"`         // debug | release | test
	CORSOrigins []string `mapstructure:"cors_origins"` // 允许的 CORS 源，空=仅 debug 模式允许 *
}

// DatabaseConfig 数据库配置
type DatabaseConfig struct {
	Host         string `mapstructure:"host"`
	Port         int    `mapstructure:"port"`
	User         string `mapstructure:"user"`
	Password     string `mapstructure:"password"`
	DBName       string `mapstructure:"dbname"`
	SSLMode      string `mapstructure:"sslmode"`
	MaxIdleConns int    `mapstructure:"max_idle_conns"`
	MaxOpenConns int    `mapstructure:"max_open_conns"`
}

// LogConfig 日志配置
type LogConfig struct {
	Level      string `mapstructure:"level"`       // debug | info | warn | error
	Filename   string `mapstructure:"filename"`    // 日志文件路径
	MaxSize    int    `mapstructure:"max_size"`    // 单文件最大 MB
	MaxBackups int    `mapstructure:"max_backups"` // 最多保留文件数
	MaxAge     int    `mapstructure:"max_age"`     // 最多保留天数
	Compress   bool   `mapstructure:"compress"`    // 是否压缩归档
}

// JWTConfig JWT 配置
type JWTConfig struct {
	Secret    string `mapstructure:"secret"`
	ExpireDay int    `mapstructure:"expire_day"`
}

// RedisConfig Redis 缓存配置
type RedisConfig struct {
	Addr     string `mapstructure:"addr"`      // 地址，如 127.0.0.1:6379
	Password string `mapstructure:"password"`  // 无密码留空
	DB       int    `mapstructure:"db"`        // 默认 DB 0
	PoolSize int    `mapstructure:"pool_size"` // 连接池大小
}

// EveSSOConfig EVE Online SSO 配置
type EveSSOConfig struct {
	ClientID        string `mapstructure:"client_id"`
	ClientSecret    string `mapstructure:"client_secret"`
	CallbackURL     string `mapstructure:"callback_url"`
	ESIBaseURL      string `mapstructure:"esi_base_url"`
	ESIAPIPrefix    string `mapstructure:"esi_api_prefix"`
	SSOAuthorizeURL string `mapstructure:"sso_authorize_url"`
	SSOTokenURL     string `mapstructure:"sso_token_url"`
}

// AppConfig 全局应用配置实例
type AppConfig struct {
	SuperAdmins []int64 `mapstructure:"super_admins"`
}

func ApplyDefaults(cfg *Config) {
	if cfg == nil {
		return
	}
	cfg.EveSSO.ESIBaseURL = normalizeBaseURL(cfg.EveSSO.ESIBaseURL, DefaultESIBaseURL)
	cfg.EveSSO.ESIAPIPrefix = normalizePrefix(cfg.EveSSO.ESIAPIPrefix, DefaultESIAPIPrefix)
	cfg.EveSSO.SSOAuthorizeURL = normalizeBaseURL(cfg.EveSSO.SSOAuthorizeURL, DefaultSSOAuthorizeURL)
	cfg.EveSSO.SSOTokenURL = normalizeBaseURL(cfg.EveSSO.SSOTokenURL, DefaultSSOTokenURL)
	if cfg.BusinessTimeZone == "" {
		cfg.BusinessTimeZone = DefaultBusinessTimeZone
	}
}

func normalizeBaseURL(raw, fallback string) string {
	v := strings.TrimSpace(raw)
	if v == "" {
		v = fallback
	}
	return strings.TrimRight(v, "/")
}

func normalizePrefix(raw, fallback string) string {
	v := strings.TrimSpace(raw)
	if v == "" {
		v = fallback
	}
	v = strings.TrimRight(v, "/")
	if v == "" {
		return ""
	}
	if !strings.HasPrefix(v, "/") {
		v = "/" + v
	}
	return v
}

func (c *Config) Validate() error {
	if c == nil {
		return fmt.Errorf("配置未加载")
	}
	if err := c.Currency.Validate(); err != nil {
		return err
	}
	if err := c.AlliancePAP.Validate(); err != nil {
		return err
	}
	if err := c.Blacklist.Validate(); err != nil {
		return err
	}
	if err := c.Organization.Validate(); err != nil {
		return err
	}
	if c.JWT.ExpireDay < 0 {
		return fmt.Errorf("jwt.expire_day 不能为负数")
	}
	if c.Database.Port < 0 || c.Database.Port > 65535 {
		return fmt.Errorf("database.port %d 非法", c.Database.Port)
	}
	if _, err := c.BusinessTimeZoneLocation(); err != nil {
		return err
	}
	return nil
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

const DefaultBusinessTimeZone = "UTC"

// businessTimeZonePattern 同时保证值可安全拼接进 PostgreSQL DSN 的无引号 TimeZone 参数。
var businessTimeZonePattern = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9_+-]*(?:/[A-Za-z0-9_+-]+){0,2}$`)

// ResolveBusinessTimeZone 返回生效的业务时区名（未配置 = DefaultBusinessTimeZone）。
func (c *Config) ResolveBusinessTimeZone() (string, error) {
	if c == nil {
		return "", fmt.Errorf("配置未加载")
	}
	name := c.BusinessTimeZone
	if name == "" {
		name = DefaultBusinessTimeZone
	}
	if !businessTimeZonePattern.MatchString(name) {
		return "", fmt.Errorf("business_timezone %q 非法：须为 IANA 时区名（字母开头，以 / 分段），且不得含空白、引号或反斜杠", name)
	}
	if strings.EqualFold(name, "Local") {
		return "", fmt.Errorf("business_timezone 不接受 Local：会静默依赖系统时区，须显式给出 IANA 时区名")
	}
	return name, nil
}

// BusinessTimeZoneLocation 返回业务时区对应的 Location；加载失败即报错，不静默回退。
func (c *Config) BusinessTimeZoneLocation() (*time.Location, error) {
	name, err := c.ResolveBusinessTimeZone()
	if err != nil {
		return nil, err
	}
	loc, err := time.LoadLocation(name)
	if err != nil {
		return nil, fmt.Errorf("business_timezone %s 加载失败：主机或镜像须提供 IANA tzdata，拒绝静默回退其他时区", name)
	}
	return loc, nil
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

const MaxIskPerCredit = int64(1) << 53

type CurrencyConfig struct {
	IskPerCredit *int64 `mapstructure:"isk_per_credit"`
}

func (c CurrencyConfig) Validate() error {
	if c.IskPerCredit == nil {
		return nil
	}
	return validateIskPerCredit(*c.IskPerCredit)
}

func ValidateRawIskPerCredit(raw any) error {
	switch v := raw.(type) {
	case nil:
		return nil
	case int:
		return validateIskPerCredit(int64(v))
	case int64:
		return validateIskPerCredit(v)
	case uint64:
		if v > uint64(math.MaxInt64) {
			return fmt.Errorf("currency.isk_per_credit %d 超过 %d，两位精度的积分换算不再可精确表示", v, MaxIskPerCredit)
		}
		return validateIskPerCredit(int64(v))
	case float32, float64:
		return fmt.Errorf("currency.isk_per_credit 必须是整数，不接受小数（弱类型解码会截断，请先修正配置文件）")
	case bool:
		return fmt.Errorf("currency.isk_per_credit 必须是整数，不接受布尔值")
	case string:
		return fmt.Errorf("currency.isk_per_credit 必须是整数，不接受字符串")
	default:
		return fmt.Errorf("currency.isk_per_credit 类型 %T 非法，只接受正整数", raw)
	}
}

func validateIskPerCredit(v int64) error {
	if v <= 0 {
		return fmt.Errorf("currency.isk_per_credit 必须为正整数，当前为 %d", v)
	}
	if v > MaxIskPerCredit {
		return fmt.Errorf("currency.isk_per_credit %d 超过 %d，两位精度的积分换算不再可精确表示", v, MaxIskPerCredit)
	}
	return nil
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

const AlliancePAPDefaultPort = 443

type AlliancePAPConfig struct {
	AllowedAuthorities []string `mapstructure:"allowed_authorities"`
}

func (a AlliancePAPConfig) Validate() error {
	for i, raw := range a.AllowedAuthorities {
		if _, err := normalizeAllowedAuthority(raw); err != nil {
			return fmt.Errorf(
				"alliance_pap.allowed_authorities 第 %d 项非法：条目只能是 hostname 或 hostname:port，"+
					"不得为空，不得包含 scheme、path、query、fragment、userinfo，不得使用通配符（不回显条目原文，请按序号在配置文件中自查）",
				i+1)
		}
	}
	return nil
}

func (a AlliancePAPConfig) AllowsAuthority(host, port string) bool {
	want, ok := alliancePAPAuthorityKey(host, port)
	if !ok {
		return false
	}
	for _, raw := range a.AllowedAuthorities {
		entry, err := normalizeAllowedAuthority(raw)
		if err != nil {
			continue
		}
		if entry == want {
			return true
		}
	}
	return false
}

func alliancePAPAuthorityKey(host, port string) (string, bool) {
	h := strings.ToLower(host)
	if !isAllowedAuthorityHost(h) {
		return "", false
	}
	p := AlliancePAPDefaultPort
	if port != "" {
		n, err := strconv.Atoi(port)
		if err != nil || n <= 0 || n > 65535 {
			return "", false
		}
		p = n
	}
	return h + ":" + strconv.Itoa(p), true
}

func normalizeAllowedAuthority(raw string) (string, error) {
	v := strings.TrimSpace(raw)
	if v == "" {
		return "", fmt.Errorf("不能为空（空白等于未提供条目）")
	}

	parsed, err := url.Parse("https://" + v)
	if err != nil {
		return "", fmt.Errorf("不是合法的 hostname[:port]")
	}
	if parsed.Opaque != "" || parsed.User != nil || parsed.Host == "" ||
		parsed.Hostname() == "" || parsed.Path != "" || parsed.RawPath != "" ||
		parsed.RawQuery != "" || parsed.ForceQuery ||
		parsed.Fragment != "" || parsed.RawFragment != "" {
		return "", fmt.Errorf("只能是 hostname 或 hostname:port，不得包含 scheme、path、query、fragment 或 userinfo")
	}
	if strings.HasSuffix(parsed.Host, ":") {
		return "", fmt.Errorf("冒号后缺少端口")
	}

	h := strings.ToLower(parsed.Hostname())
	if !isAllowedAuthorityHost(h) {
		if strings.Contains(h, "*") {
			return "", fmt.Errorf("不支持通配符，必须逐台精确列出")
		}
		return "", fmt.Errorf("不是合法的 hostname 或 IP 字面量")
	}

	p := AlliancePAPDefaultPort
	if sp := parsed.Port(); sp != "" {
		n, err := strconv.Atoi(sp)
		if err != nil || n <= 0 || n > 65535 {
			return "", fmt.Errorf("端口 %q 不在 1-65535 范围内", sp)
		}
		p = n
	}
	return h + ":" + strconv.Itoa(p), nil
}

func isAllowedAuthorityHost(h string) bool {
	if h == "" || len(h) > 253 {
		return false
	}
	if net.ParseIP(h) != nil {
		return true
	}
	if strings.ContainsAny(h, "*%@[]:/\\ \t") {
		return false
	}
	for _, label := range strings.Split(h, ".") {
		if len(label) == 0 || len(label) > 63 {
			return false
		}
		if label[0] == '-' || label[len(label)-1] == '-' {
			return false
		}
		for i := 0; i < len(label); i++ {
			c := label[i]
			ok := c >= 'a' && c <= 'z' || c >= '0' && c <= '9' || c == '-' || c == '_'
			if !ok {
				return false
			}
		}
	}
	return true
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

const (
	BlacklistSheetExportBase  = "https://docs.google.com/spreadsheets/d/"
	BlacklistSheetExportQuery = "/export?format=csv&gid="
	BlacklistDefaultSheetGID  = "0"

	MaxBlacklistSheetIDLength  = 64
	MaxBlacklistSheetGIDLength = 32
)

var (
	blacklistSheetIDPattern  = regexp.MustCompile(`^[A-Za-z0-9_-]+$`)
	blacklistSheetGIDPattern = regexp.MustCompile(`^[0-9]+$`)
)

type BlacklistConfig struct {
	GoogleSheetID  string `mapstructure:"google_sheet_id"`
	GoogleSheetGID string `mapstructure:"google_sheet_gid"`
}

func (b BlacklistConfig) Validate() error {
	if b.GoogleSheetID == "" {
		if b.GoogleSheetGID != "" {
			return fmt.Errorf("blacklist.google_sheet_gid 需要同时提供 blacklist.google_sheet_id（只配 gid 等于没有来源）")
		}
		return nil
	}
	if !ValidBlacklistSheetID(b.GoogleSheetID) {
		return fmt.Errorf("blacklist.google_sheet_id 非法：只能是不超过 %d 个字符的 ASCII 字母、数字、下划线与连字符"+
			"（不接受 URL、主机名、空白或其他标点；不回显原值）", MaxBlacklistSheetIDLength)
	}
	if !ValidBlacklistSheetGID(b.GoogleSheetGID) {
		return fmt.Errorf("blacklist.google_sheet_gid 非法：留空即默认页签，否则只能是不超过 %d 位的十进制数字（不回显原值）",
			MaxBlacklistSheetGIDLength)
	}
	return nil
}

// SheetExportURL turns the install configuration into the one deterministic
// CSV export URL. It distinguishes the three states callers must not confuse:
// configured=false with nil error means the install defines no blacklist
// source at all (the blacklist does not apply here); a non-nil error means a
// source is configured but its value is invalid, which is a configuration
// error, not "not applicable".
func (b BlacklistConfig) SheetExportURL() (url string, configured bool, err error) {
	if b.GoogleSheetID == "" {
		return "", false, nil
	}
	if !ValidBlacklistSheetID(b.GoogleSheetID) {
		return "", true, fmt.Errorf("blacklist.google_sheet_id 非法：只能是不超过 %d 个字符的 ASCII 字母、数字、下划线与连字符（不接受 URL、主机名、空白或其他标点；不回显原值）", MaxBlacklistSheetIDLength)
	}
	gid := b.GoogleSheetGID
	if gid == "" {
		gid = BlacklistDefaultSheetGID
	}
	if !ValidBlacklistSheetGID(gid) {
		return "", true, fmt.Errorf("blacklist.google_sheet_gid 非法：留空即默认页签，否则只能是不超过 %d 位的十进制数字（不回显原值）", MaxBlacklistSheetGIDLength)
	}
	return BlacklistSheetExportBase + b.GoogleSheetID + BlacklistSheetExportQuery + gid, true, nil
}

func ValidBlacklistSheetID(raw string) bool {
	return len(raw) <= MaxBlacklistSheetIDLength && blacklistSheetIDPattern.MatchString(raw)
}

func ValidBlacklistSheetGID(raw string) bool {
	if raw == "" {
		return true
	}
	return len(raw) <= MaxBlacklistSheetGIDLength && blacklistSheetGIDPattern.MatchString(raw)
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

const MaxOrganizationSlugLength = 63

type OrganizationConfig struct {
	Slug                 string                  `mapstructure:"slug"`
	PrimaryCorporationID int64                   `mapstructure:"primary_corporation_id"`
	DisplayName          string                  `mapstructure:"display_name"`
	SiteTitle            string                  `mapstructure:"site_title"`
	Links                map[string]string       `mapstructure:"links"`
	AdmissionTargets     []AdmissionTargetConfig `mapstructure:"admission_targets"`
	Tenure               *TenureScopeConfig      `mapstructure:"tenure"`
}

func (o *OrganizationConfig) Validate() error {
	if o == nil {
		return nil
	}
	if o.PrimaryCorporationID <= 0 {
		return fmt.Errorf("organization.primary_corporation_id %d 非法：必须是显式配置的正数军团 ID，不内置默认组织", o.PrimaryCorporationID)
	}
	if err := validateOrganizationSlug(o.Slug); err != nil {
		return err
	}
	if strings.TrimSpace(o.DisplayName) == "" {
		return fmt.Errorf("organization.display_name 不能为空（仅空白等于未提供显示名称）")
	}
	if err := validateOrganizationLinks(o.Links); err != nil {
		return err
	}
	if err := validateAdmissionTargets(o.AdmissionTargets); err != nil {
		return err
	}
	return validateTenureScope(o.Tenure)
}

func (o *OrganizationConfig) ValidateRequired() error {
	if o == nil {
		return fmt.Errorf("缺少 organization 配置：主军团 ID、slug 与显示名称必须显式声明，不回退任何内置组织默认值")
	}
	return o.Validate()
}

func (c *Config) ValidateOrganizationRequired() error {
	if c == nil {
		return fmt.Errorf("配置未加载")
	}
	return c.Organization.ValidateRequired()
}

func validateOrganizationSlug(slug string) error {
	if len(slug) == 0 {
		return fmt.Errorf("organization.slug 不能为空：运行键必须显式配置")
	}
	if len(slug) > MaxOrganizationSlugLength {
		return fmt.Errorf("organization.slug %q 长度 %d 超过上限 %d", slug, len(slug), MaxOrganizationSlugLength)
	}
	for i := 0; i < len(slug); i++ {
		ch := slug[i]
		switch {
		case ch >= 'a' && ch <= 'z', ch >= '0' && ch <= '9':
		case ch == '-':
			if i == 0 || i == len(slug)-1 {
				return fmt.Errorf("organization.slug %q 非法：连字符只能出现在内部，首尾必须是 ASCII 小写字母或数字", slug)
			}
		default:
			return fmt.Errorf("organization.slug %q 非法：只允许 ASCII 小写字母、数字与内部连字符（第 %d 个字节 %q）", slug, i+1, string(ch))
		}
	}
	return nil
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

const MaxOrganizationLinkByteLength = 2048

type organizationLinkKind int

const (
	organizationLinkStatic organizationLinkKind = iota
	organizationLinkProfileBase
)

var organizationLinkRegistry = map[string]struct {
	Description string
	Kind        organizationLinkKind
}{
	"srp_help": {
		Description: "SRP 申请说明页（组织自有的静态帮助文档）",
		Kind:        organizationLinkStatic,
	},
	"seat_directory": {
		Description: "SeAT 成员列表等静态页面",
		Kind:        organizationLinkStatic,
	},
	"seat_profile_base": {
		Description: "SeAT 人物详情页的路径前缀，由消费方拼接具体人物地址",
		Kind:        organizationLinkProfileBase,
	},
	"discord": {
		Description: "公开社区邀请地址（组织公共入口，不是成员个人 Discord 标识）",
		Kind:        organizationLinkStatic,
	},
	"recruit_guide": {
		Description: "招募指引页",
		Kind:        organizationLinkStatic,
	},
}

func KnownOrganizationLinkKeys() []string {
	keys := make([]string, 0, len(organizationLinkRegistry))
	for k := range organizationLinkRegistry {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}

func validateOrganizationLinks(links map[string]string) error {
	if len(links) == 0 {
		return nil
	}
	keys := make([]string, 0, len(links))
	for k := range links {
		keys = append(keys, k)
	}
	sort.Strings(keys)

	for _, key := range keys {
		if key == "" {
			return fmt.Errorf("organization.links.<空键名> 非法：键名只能是 %s 之一（空键名等于写了半行配置）",
				strings.Join(KnownOrganizationLinkKeys(), ", "))
		}
		spec, ok := organizationLinkRegistry[key]
		if !ok {
			return fmt.Errorf("organization.links.%s 不是固定的公开外链键，可用键：%s（未登记的键一律拒绝，不回退任何默认链接）",
				organizationLinkKeyLabel(key), strings.Join(KnownOrganizationLinkKeys(), ", "))
		}
		if err := validateOrganizationLinkValue(key, links[key], spec.Kind); err != nil {
			return err
		}
	}
	return nil
}

func validateOrganizationLinkValue(key, raw string, kind organizationLinkKind) error {
	if raw == "" {
		return fmt.Errorf("organization.links.%s 不能为空：留空（不写这一行）才是合法的未配置，"+
			"写成空字符串等于声明了却没有值，也不会回退任何内置默认主机", key)
	}
	if len(raw) > MaxOrganizationLinkByteLength {
		return fmt.Errorf("organization.links.%s 非法：长度 %d 字节超过上限 %d 字节（不回显原值，请按键名在配置文件中自查）",
			key, len(raw), MaxOrganizationLinkByteLength)
	}
	if strings.ContainsRune(raw, '\\') {
		return fmt.Errorf("organization.links.%s 非法：不得包含反斜线（\\ 会被当作路径分隔符，"+
			"可用于伪造主机归属；不回显原值）", key)
	}
	for i := 0; i < len(raw); i++ {
		if c := raw[i]; c <= 0x20 || c == 0x7f {
			return fmt.Errorf("organization.links.%s 非法：不得包含空白或控制字符"+
				"（首尾空白、内部空格、换行一律拒绝；不回显原值）", key)
		}
	}

	parsed, err := url.Parse(raw)
	if err != nil {
		return fmt.Errorf("organization.links.%s 非法：不是可解析的 URL（百分号转义残缺等；不回显原值）", key)
	}
	if parsed.Scheme != "https" || parsed.Opaque != "" || parsed.Host == "" {
		return fmt.Errorf("organization.links.%s 非法：必须是绝对 HTTPS 地址"+
			"（scheme 为 https 且带主机名；http、//开头、纯路径等一律拒绝；不回显原值）", key)
	}
	if parsed.User != nil {
		return fmt.Errorf("organization.links.%s 非法：不得包含 userinfo（user 或 user:password@ 形态"+
			"会把凭据放进对外展示的链接；不回显原值）", key)
	}
	host := strings.ToLower(parsed.Hostname())
	if host == "" || !isAllowedAuthorityHost(host) {
		return fmt.Errorf("organization.links.%s 非法：主机名缺失或不是合法 hostname / IP 字面量"+
			"（不接受通配符、非 ASCII 国际化域名、空白与分隔符；不回显原值）", key)
	}
	if strings.HasSuffix(parsed.Host, ":") {
		return fmt.Errorf("organization.links.%s 非法：主机名后的冒号缺少端口（不回显原值）", key)
	}

	if kind == organizationLinkProfileBase {
		if parsed.RawQuery != "" || parsed.ForceQuery || parsed.Fragment != "" || parsed.RawFragment != "" {
			return fmt.Errorf("organization.links.seat_profile_base 非法：人物详情前缀不得带 query 或 fragment" +
				"（参数与锚点属于拼接出来的人物地址，不属于前缀；不回显原值）")
		}
		if !strings.HasSuffix(raw, "/") {
			return fmt.Errorf("organization.links.seat_profile_base 非法：人物详情前缀必须以 / 结尾" +
				"（消费方直接在其后拼接人物地址，缺尾斜杠会拼出错误路径；不回显原值）")
		}
	}
	return nil
}

func organizationLinkKeyLabel(key string) string {
	const maxEchoedKeyLength = 64
	if len(key) == 0 || len(key) > maxEchoedKeyLength {
		return "‹未回显›"
	}
	for i := 0; i < len(key); i++ {
		c := key[i]
		if c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || c == '_' || c == '-' {
			continue
		}
		return "‹非配置键形态，未回显›"
	}
	return key
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

const (
	AdmissionEvidenceLauncher    = "launcher"
	AdmissionEvidenceSeatProfile = "seat_profile"
)

func isKnownAdmissionEvidence(kind string) bool {
	return kind == AdmissionEvidenceLauncher || kind == AdmissionEvidenceSeatProfile
}

type AdmissionTargetConfig struct {
	CorporationID int64  `mapstructure:"corporation_id"`
	DisplayName   string `mapstructure:"display_name"`
	// RequiredEvidence lists the evidence kinds new-member applications to
	// this target must provide. Missing or empty means no evidence is
	// required; it never falls back to the historical two screenshots.
	RequiredEvidence []string `mapstructure:"required_evidence"`
}

func validateAdmissionTargets(targets []AdmissionTargetConfig) error {
	seen := make(map[int64]struct{}, len(targets))
	for i, target := range targets {
		if target.CorporationID <= 0 {
			return fmt.Errorf("organization.admission_targets[%d].corporation_id %d 非法：必须是显式配置的正数军团 ID，不内置默认目标", i, target.CorporationID)
		}
		if strings.TrimSpace(target.DisplayName) == "" {
			return fmt.Errorf("organization.admission_targets[%d].display_name 不能为空（仅空白等于未提供显示名称）", i)
		}
		if _, duplicate := seen[target.CorporationID]; duplicate {
			return fmt.Errorf("organization.admission_targets 含重复的 corporation_id %d（第 %d 项）", target.CorporationID, i+1)
		}
		seen[target.CorporationID] = struct{}{}
		kinds := make(map[string]struct{}, len(target.RequiredEvidence))
		for _, kind := range target.RequiredEvidence {
			if !isKnownAdmissionEvidence(kind) {
				return fmt.Errorf("organization.admission_targets[%d].required_evidence 含未知类型 %q：仅允许 launcher、seat_profile", i, kind)
			}
			if _, duplicate := kinds[kind]; duplicate {
				return fmt.Errorf("organization.admission_targets[%d].required_evidence 含重复类型 %q", i, kind)
			}
			kinds[kind] = struct{}{}
		}
	}
	return nil
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

const MaxTenureScopeCorporations = 256

type TenureScopeConfig struct {
	CorporationIDs []int64 `mapstructure:"corporation_ids"`
}

const tenureScopeVersionPrefix = "tenure-scope:v1"

func validateTenureScope(scope *TenureScopeConfig) error {
	if scope == nil || len(scope.CorporationIDs) == 0 {
		return nil
	}
	if len(scope.CorporationIDs) > MaxTenureScopeCorporations {
		return fmt.Errorf("organization.tenure.corporation_ids 条目数 %d 超过上限 %d",
			len(scope.CorporationIDs), MaxTenureScopeCorporations)
	}
	seen := make(map[int64]struct{}, len(scope.CorporationIDs))
	for i, corporationID := range scope.CorporationIDs {
		if corporationID <= 0 {
			return fmt.Errorf("organization.tenure.corporation_ids[%d] %d 非法：必须是显式配置的正数军团 ID，不从成员主团或盟友推断", i, corporationID)
		}
		if _, duplicate := seen[corporationID]; duplicate {
			return fmt.Errorf("organization.tenure.corporation_ids 含重复的军团 ID %d（第 %d 项）", corporationID, i+1)
		}
		seen[corporationID] = struct{}{}
	}
	return nil
}

func NormalizeTenureScopeCorporationIDs(ids []int64) []int64 {
	if len(ids) == 0 {
		return nil
	}
	normalized := make([]int64, 0, len(ids))
	seen := make(map[int64]struct{}, len(ids))
	for _, id := range ids {
		if id <= 0 {
			continue
		}
		if _, duplicate := seen[id]; duplicate {
			continue
		}
		seen[id] = struct{}{}
		normalized = append(normalized, id)
	}
	sort.Slice(normalized, func(i, j int) bool { return normalized[i] < normalized[j] })
	if len(normalized) == 0 {
		return nil
	}
	return normalized
}

func TenureScopeVersionOf(normalizedIDs []int64) string {
	if len(normalizedIDs) == 0 {
		return ""
	}
	parts := make([]string, 0, len(normalizedIDs))
	for _, id := range normalizedIDs {
		parts = append(parts, strconv.FormatInt(id, 10))
	}
	digest := sha256.Sum256([]byte(tenureScopeVersionPrefix + ":" + strings.Join(parts, ",")))
	return tenureScopeVersionPrefix + ":" + hex.EncodeToString(digest[:16])
}

func (o *OrganizationConfig) EffectiveTenureScope() (corporationIDs []int64, scopeVersion string, ok bool) {
	if o == nil || o.Tenure == nil || len(o.Tenure.CorporationIDs) == 0 {
		return nil, "", false
	}
	normalized := NormalizeTenureScopeCorporationIDs(o.Tenure.CorporationIDs)
	if len(normalized) == 0 {
		return nil, "", false
	}
	return normalized, TenureScopeVersionOf(normalized), true
}
