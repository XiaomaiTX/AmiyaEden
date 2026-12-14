'use client'

import type { ComponentProps } from 'react'
import { NavMain } from '@/components/nav-main'
import { NavUser } from '@/components/nav-user'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '@/components/ui/sidebar'
import { useI18n } from '@/i18n'
import { buildShellMenuSections } from '@/layout/menu-config'
import { buildEveCharacterPortraitUrl, buildEveCorporationLogoUrl } from '@/lib/eve-image'
import { resolveSiteDisplayName } from '@/lib/site-links'
import { useBadgeStore, useSessionStore } from '@/stores'
import { useSiteConfigStore } from '@/stores/site-config-store'
import { useAdmissionContext } from '@/hooks/use-admission-context'

export function AppSidebar({ ...props }: ComponentProps<typeof Sidebar>) {
  const { t } = useI18n()
  const { context: admissionContext } = useAdmissionContext()
  const siteConfig = useSiteConfigStore((state) => state.config)
  const displayName = resolveSiteDisplayName(siteConfig)
  const corporationLogoUrl = buildEveCorporationLogoUrl(siteConfig?.primary_corporation_id ?? 0)
  const characterName = useSessionStore((state) => state.characterName)
  const characterId = useSessionStore((state) => state.characterId)
  const primaryCharacterId = useSessionStore((state) => state.primaryCharacterId)
  const isLoggedIn = useSessionStore((state) => state.isLoggedIn)
  const roles = useSessionStore((state) => state.roles)
  const corpCapabilities = useSessionStore((state) => state.corpCapabilities)
  const isCurrentlyNewbro = useSessionStore((state) => state.isCurrentlyNewbro)
  const isMentorMenteeEligible = useSessionStore((state) => state.isMentorMenteeEligible)
  const badgeCounts = useBadgeStore((state) => state.counts)

  const sections = buildShellMenuSections(
    {
      isLoggedIn,
      roles,
      corpCapabilities,
      isCurrentlyNewbro,
      isMentorMenteeEligible,
    },
    badgeCounts,
    admissionContext
  )

  return (
    <Sidebar variant="inset" {...props}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" href="/">
              {corporationLogoUrl ? (
                <img
                  className="size-8 shrink-0 rounded-lg object-cover"
                  src={corporationLogoUrl}
                  alt={displayName}
                />
              ) : (
                <svg
                  aria-hidden="true"
                  className="size-8 shrink-0 rounded-lg"
                  viewBox="0 0 64 64"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <rect width="64" height="64" rx="14" className="fill-sidebar-primary" />
                  <path
                    d="M16 14h32v10H28v8h16v10H28v8h20v10H16z"
                    className="fill-primary-foreground"
                  />
                  <path d="M28 24h20v8H28z" className="fill-primary-foreground" />
                </svg>
              )}
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">{displayName}</span>
                <span className="truncate text-xs">{t('shell.subtitle')}</span>
              </div>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <NavMain sections={sections} />
      </SidebarContent>
      <SidebarFooter>
        <NavUser
          user={{
            name: characterName ?? t('shell.guest'),
            email:
              roles.map((role) => t(`userAdmin.roles.${role}`)).join(', ') ||
              t('userAdmin.roles.guest'),
            avatar: buildEveCharacterPortraitUrl(primaryCharacterId ?? characterId ?? 0),
          }}
        />
      </SidebarFooter>
    </Sidebar>
  )
}
