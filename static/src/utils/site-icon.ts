import type { PublicSiteConfig } from '@/api/generated/client'
import { buildEveCorporationLogoUrl } from '@/utils/eve-image'

export const SITE_FAVICON_SIZE = 64

export function resolveSiteFaviconUrl(config: PublicSiteConfig | null): string | null {
  return buildEveCorporationLogoUrl(config?.primary_corporation_id ?? 0, SITE_FAVICON_SIZE) || null
}

export function applySiteFavicon(config: PublicSiteConfig | null): void {
  const href = resolveSiteFaviconUrl(config)
  if (!href) return

  let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
  if (!link) {
    link = document.createElement('link')
    link.rel = 'icon'
    document.head.appendChild(link)
  }
  link.type = 'image/png'
  link.href = href
}
