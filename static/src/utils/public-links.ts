import type { PublicSiteConfig, PublicSiteConfigLinks } from '@/api/generated/client'
import { PRODUCT_IDENTITY } from '@/constants/system-identity'

export const EMPTY_PUBLIC_LINKS: PublicSiteConfigLinks = Object.freeze({})

export function resolvePublicSiteTitle(
  config: Pick<PublicSiteConfig, 'display_name' | 'site_title'> | null
): string {
  if (!config) return PRODUCT_IDENTITY.name
  const siteTitle = config.site_title?.trim()
  if (siteTitle) return siteTitle
  const displayName = config.display_name?.trim()
  return displayName || PRODUCT_IDENTITY.name
}

export function resolvePublicLinks(
  config: Pick<PublicSiteConfig, 'links'> | null
): PublicSiteConfigLinks {
  return config?.links ?? EMPTY_PUBLIC_LINKS
}

export function buildSeatProfileUrl(base: string | undefined, characterId: number): string | null {
  if (!base) return null
  if (!Number.isInteger(characterId) || characterId <= 0) return null
  return `${base}${characterId}`
}
