package utils

import "amiya-eden/global"

func EffectiveTenureScopeVersion() string {
	if global.Config == nil || global.Config.Organization == nil {
		return ""
	}
	_, version, ok := global.Config.Organization.EffectiveTenureScope()
	if !ok {
		return ""
	}
	return version
}

func ScopedTenureDays(days *int, storedScopeVersion *string, effectiveScopeVersion string) *int {
	if effectiveScopeVersion == "" || days == nil || *days < 0 {
		return nil
	}
	if storedScopeVersion == nil || *storedScopeVersion != effectiveScopeVersion {
		return nil
	}
	return days
}
