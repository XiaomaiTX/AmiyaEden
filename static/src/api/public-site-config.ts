import { getPublicSiteConfig } from './generated/client'
import type { PublicSiteConfig } from './generated/client'
import { unwrapContract } from './response'

export function fetchPublicSiteConfig(): Promise<PublicSiteConfig> {
  return unwrapContract(getPublicSiteConfig({ showErrorMessage: false }))
}
