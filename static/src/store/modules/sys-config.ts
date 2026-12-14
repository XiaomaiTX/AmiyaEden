import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { fetchPublicSiteConfig } from '@/api/public-site-config'
import type { PublicSiteConfig } from '@/api/generated/client'
import neutralLogo from '@imgs/common/logo.webp'
import { buildEveCorporationLogoUrl } from '@/utils/eve-image'
import { applySiteFavicon } from '@/utils/site-icon'
import { resolvePublicLinks, resolvePublicSiteTitle } from '@/utils/public-links'
import { syncDisplayLabels } from '@/locales/labels'

export const useSysConfigStore = defineStore('sysConfig', () => {
  const loading = ref(false)
  const loaded = ref(false)

  const publicConfig = ref<PublicSiteConfig | null>(null)

  let pending: Promise<void> | null = null
  let version = 0

  async function load(requestVersion: number): Promise<void> {
    loading.value = true
    try {
      const config = await fetchPublicSiteConfig()
      if (requestVersion === version) {
        publicConfig.value = config
        syncDisplayLabels(config)
        applySiteFavicon(config)
      }
    } catch {
      if (requestVersion === version && !loaded.value) {
        publicConfig.value = null
        syncDisplayLabels(null)
      }
    } finally {
      if (requestVersion === version) {
        loaded.value = true
        loading.value = false
        pending = null
      }
    }
  }

  function refresh(): Promise<void> {
    pending = load(++version)
    return pending
  }

  const siteTitle = computed(() => resolvePublicSiteTitle(publicConfig.value))

  const publicLinks = computed(() => resolvePublicLinks(publicConfig.value))

  const logoUrl = computed(
    () => buildEveCorporationLogoUrl(publicConfig.value?.primary_corporation_id ?? 0) || neutralLogo
  )

  async function ensureLoaded(): Promise<void> {
    if (pending) await pending
    else if (!loaded.value) await refresh()
  }

  return {
    publicConfig,
    publicLinks,
    siteTitle,
    logoUrl,
    loading,
    loaded,
    ensureLoaded,
    refresh
  }
})
