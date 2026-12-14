import { NEUTRAL_SITE_DISPLAY_NAME } from '@/stores/site-config-store'
import type { PublicSiteConfig } from '@/api/generated/client'

export const NEUTRAL_SITE_TITLE = NEUTRAL_SITE_DISPLAY_NAME

export function resolveSiteTitle(config: PublicSiteConfig | null): string {
  const title = config?.site_title?.trim()
  if (title) return title
  return resolveSiteDisplayName(config)
}

export function resolveSiteDisplayName(config: PublicSiteConfig | null): string {
  const displayName = config?.display_name?.trim()
  if (displayName) return displayName
  return NEUTRAL_SITE_DISPLAY_NAME
}

export function buildSeatProfileUrl(
  base: string | undefined | null,
  characterId: number | null | undefined
): string | null {
  if (!base) return null
  if (typeof characterId !== 'number' || !Number.isInteger(characterId) || characterId <= 0) {
    return null
  }
  return `${base}${characterId}`
}
