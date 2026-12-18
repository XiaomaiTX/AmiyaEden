import type { PropsWithChildren } from 'react'
import { I18nProvider as AriaI18nProvider } from 'react-aria-components'
import { useEffect, useMemo, useState } from 'react'
import {
  ensureLocaleLoaded,
  I18nContext,
  isLocaleLoaded,
  resolveDisplayLabels,
  resolveLocaleText,
} from '@/i18n/context'
import { usePreferenceStore } from '@/stores'
import { useSiteConfigStore } from '@/stores/site-config-store'

export function I18nProvider({ children }: PropsWithChildren) {
  const locale = usePreferenceStore((state) => state.locale)
  const siteConfig = useSiteConfigStore((state) => state.config)
  const [loadedVersion, setLoadedVersion] = useState(0)

  useEffect(() => {
    if (isLocaleLoaded(locale)) {
      return
    }
    let cancelled = false
    void ensureLocaleLoaded(locale).then(() => {
      if (!cancelled) {
        setLoadedVersion((version) => version + 1)
      }
    })
    return () => {
      cancelled = true
    }
  }, [locale])

  const value = useMemo(() => {
    // Inject the display labels into every lookup so call sites stay plain
    // `t(key)`; templates without the placeholder are unaffected, and an
    // explicit var at the call site still wins over the injected value.
    const labels = resolveDisplayLabels(locale, siteConfig)
    return {
      locale,
      t: (key: string, vars?: Record<string, string | number>) =>
        resolveLocaleText(locale, key, { ...labels, ...vars }),
    }
  }, [locale, loadedVersion, siteConfig])

  return (
    <AriaI18nProvider locale={locale}>
      <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
    </AriaI18nProvider>
  )
}
