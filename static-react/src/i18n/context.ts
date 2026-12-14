import { createContext, useContext } from 'react'

export type I18nLocale = 'zh-CN' | 'en-US'

type LocaleDictionary = Record<string, unknown>

const localeLoaders: Record<I18nLocale, () => Promise<{ default: LocaleDictionary }>> = {
  'zh-CN': () => import('@/i18n/messages/zh-CN') as Promise<{ default: LocaleDictionary }>,
  'en-US': () => import('@/i18n/messages/en-US') as Promise<{ default: LocaleDictionary }>,
}

export const dictionaries: Partial<Record<I18nLocale, LocaleDictionary>> = {}

const localeLoadsInFlight = new Map<I18nLocale, Promise<void>>()

export function isLocaleLoaded(locale: I18nLocale): boolean {
  return dictionaries[locale] !== undefined
}

export function ensureLocaleLoaded(locale: I18nLocale): Promise<void> {
  if (isLocaleLoaded(locale)) {
    return Promise.resolve()
  }

  const pending = localeLoadsInFlight.get(locale)
  if (pending) {
    return pending
  }

  const task = localeLoaders[locale]()
    .then((mod) => {
      dictionaries[locale] = mod.default
    })
    .finally(() => {
      localeLoadsInFlight.delete(locale)
    })

  localeLoadsInFlight.set(locale, task)
  return task
}

function getByPath(source: Record<string, unknown>, path: string): string | undefined {
  const value = path.split('.').reduce<unknown>((acc, segment) => {
    if (!acc || typeof acc !== 'object') {
      return undefined
    }
    return (acc as Record<string, unknown>)[segment]
  }, source)

  return typeof value === 'string' ? value : undefined
}

function resolveReference(
  locale: I18nLocale,
  key: string,
  visited: Set<string>
): string | undefined {
  if (visited.has(key)) {
    return undefined
  }

  visited.add(key)

  const dictionary =
    dictionaries[locale] ?? dictionaries['zh-CN'] ?? dictionaries['en-US']
  if (!dictionary) {
    return undefined
  }
  const value = getByPath(dictionary, key)
  if (value === undefined) {
    return undefined
  }

  if (value.startsWith('@:')) {
    return resolveReference(locale, value.slice(2), visited)
  }

  return value
}

function interpolateText(value: string, vars?: Record<string, string | number>) {
  if (!vars) {
    return value
  }

  return value.replace(/\{(\w+)\}/g, (match, key: string) => {
    const replacement = vars[key]
    return replacement === undefined ? match : String(replacement)
  })
}

export function resolveLocaleText(
  locale: I18nLocale,
  key: string,
  vars?: Record<string, string | number>
) {
  const value = resolveReference(locale, key, new Set())
  return value === undefined ? key : interpolateText(value, vars)
}

export interface DisplayLabelVars {
  walletLabel: string
  hallLabel: string
}

/**
 * Resolve the administrator-configured display labels with neutral defaults.
 *
 * Defaults are literal dictionary entries without any placeholder, so this
 * stays a plain function instead of living in the i18n provider: injecting the
 * labels through the provider's own `t` would make each default lookup call
 * the injecting `t` recursively. An empty or whitespace-only custom label
 * counts as unset and restores the built-in default. Callers must render the
 * result as React text and pass it to `t` only as an interpolation variable —
 * interpolation never re-parses a replacement, so a label is never treated as
 * a template or as HTML.
 */
export function resolveDisplayLabels(
  locale: I18nLocale,
  config: { wallet_label?: string; hall_label?: string } | null | undefined
): DisplayLabelVars {
  const trim = (value: string | undefined) => value?.trim() ?? ''
  return {
    walletLabel:
      trim(config?.wallet_label) || resolveLocaleText(locale, 'display.walletDefault'),
    hallLabel: trim(config?.hall_label) || resolveLocaleText(locale, 'display.hallDefault'),
  }
}

type TranslateFunction = (key: string, vars?: Record<string, string | number>) => string

interface I18nContextValue {
  locale: I18nLocale
  t: TranslateFunction
}

export const I18nContext = createContext<I18nContextValue>({
  locale: 'zh-CN',
  t: (key: string, vars?: Record<string, string | number>) => {
    const defaults = resolveDisplayLabels('zh-CN', null)
    return resolveLocaleText('zh-CN', key, { ...defaults, ...vars })
  },
})

export function useI18n() {
  return useContext(I18nContext)
}
