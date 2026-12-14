package bootstrap

import (
	"amiya-eden/config"
	"amiya-eden/global"
	"fmt"

	"github.com/spf13/viper"
)

// InitConfig 读取并解析配置文件
func InitConfig() {
	viper.SetConfigName("config")
	viper.SetConfigType("yaml")
	viper.AddConfigPath("./config")
	viper.AddConfigPath(".")

	// 支持从环境变量覆盖配置
	viper.AutomaticEnv()

	cfg, err := loadConfig(configSource{
		read:      viper.ReadInConfig,
		unmarshal: func(v any) error { return viper.Unmarshal(v) },
		rawValue:  viper.Get,
	})
	if err != nil {
		panic(fmt.Sprintf("加载配置失败: %v", err))
	}

	identity, err := global.NewInstallationIdentity(cfg)
	if err != nil {
		panic(fmt.Sprintf("组织配置无效: %v", err))
	}
	if err := global.SetOrganizationIdentity(identity); err != nil {
		panic(fmt.Sprintf("初始化组织身份失败: %v", err))
	}
	global.Config = cfg

	// 监听配置文件变化（热重载）
	viper.WatchConfig()
}

type configSource struct {
	read      func() error
	unmarshal func(any) error
	rawValue  func(string) any
}

func loadConfig(src configSource) (*config.Config, error) {
	if err := src.read(); err != nil {
		return nil, fmt.Errorf("读取配置文件失败: %w", err)
	}

	if src.rawValue != nil {
		if err := config.ValidateRawIskPerCredit(src.rawValue("currency.isk_per_credit")); err != nil {
			return nil, fmt.Errorf("配置文件校验失败: %w", err)
		}
	}

	var cfg config.Config
	if err := src.unmarshal(&cfg); err != nil {
		return nil, fmt.Errorf("解析配置文件失败: %w", err)
	}
	config.ApplyDefaults(&cfg)

	if err := cfg.Validate(); err != nil {
		return nil, fmt.Errorf("配置文件校验失败: %w", err)
	}

	return &cfg, nil
}
