import { create } from 'zustand'
import { getPublicSiteConfig } from '@/api/generated/client'
import { unwrapContract } from '@/api/response'
import type { PublicSiteConfig, PublicSiteConfigLinks } from '@/api/generated/client'

export const NEUTRAL_SITE_DISPLAY_NAME = 'AmiyaEden'

interface SiteConfigStoreState {
  config: PublicSiteConfig | null
  loaded: boolean
  load: () => Promise<void>
  refresh: () => Promise<void>
}

let inFlight: Promise<void> | null = null
let requestVersion = 0

function startFetch(set: (partial: Partial<SiteConfigStoreState>) => void): Promise<void> {
  const version = ++requestVersion
  const apply = (config: PublicSiteConfig | null) => {
    if (version === requestVersion) set({ config, loaded: true })
  }
  const request = unwrapContract(getPublicSiteConfig(), '')
    .then(apply)
    .catch(() => apply(null))
    .finally(() => {
      if (inFlight === settled) inFlight = null
    })
  const settled = request.catch(() => {})
  inFlight = settled
  return request
}

export const useSiteConfigStore = create<SiteConfigStoreState>((set, get) => {
  return {
    config: null,
    loaded: false,
    load: () => {
      if (get().loaded) return Promise.resolve()
      return inFlight ?? startFetch(set)
    },
    refresh: () => {
      set({ loaded: false })
      return startFetch(set)
    },
  }
})

export function useSiteLink(key: keyof PublicSiteConfigLinks): string | undefined {
  return useSiteConfigStore((state) => state.config?.links?.[key])
}
