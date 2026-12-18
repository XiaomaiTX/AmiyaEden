import { getMenuGroupLabel } from '@/layout/menu-config'
import { Breadcrumb } from '@/components/ui/breadcrumb'
import { ChevronRight } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { appRouteSpecs } from '@/app/migration-routes'
import { ModeToggle } from '@/components/mode-toggle'
import { Button } from '@/components/ui/button'
import { SidebarTrigger } from '@/components/ui/sidebar'
import { useI18n } from '@/i18n'
import { usePreferenceStore } from '@/stores'

function getRouteTitle(pathname: string, t: (key: string) => string) {
  const found = appRouteSpecs.find((item) => {
    if (!item.path) return pathname === '/'
    const pattern = `^/${item.path.replace(/:[^/]+/g, '[^/]+')}$`
    return new RegExp(pattern).test(pathname)
  })
  return {
    title: found ? t(found.titleKey) : t('shell.unnamedPage'),
    group: found?.path ? getMenuGroupLabel(found.path) : undefined,
  }
}

export function HeaderBar() {
  const { t } = useI18n()
  const location = useLocation()
  const { title, group } = getRouteTitle(location.pathname, t)

  const locale = usePreferenceStore((state) => state.locale)
  const setLocale = usePreferenceStore((state) => state.setLocale)

  return (
    <header className="flex min-h-14 items-center justify-between border-b bg-background/95 gap-2 px-2 backdrop-blur sm:px-4">
      <div className="flex min-w-0 items-center gap-1 sm:gap-3">
        <SidebarTrigger />
        <Breadcrumb className="flex min-w-0 items-center gap-2 text-sm">
          {group && (
            <span className="hidden shrink-0 items-center gap-2 text-muted-foreground lg:flex">
              {t(group)}
              <ChevronRight aria-hidden className="size-3.5" />
            </span>
          )}
          <span aria-current="page" className="truncate font-medium" title={title}>
            {title}
          </span>
        </Breadcrumb>
      </div>

      <div className="flex shrink-0 items-center gap-1 sm:gap-2">
        <Link to="/characters" className="text-xs font-medium sm:text-sm">
          {t('nav.system.userCenter')}
        </Link>
        <ModeToggle />
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={t('common.switchLocale')}
          onClick={() => setLocale(locale === 'zh-CN' ? 'en-US' : 'zh-CN')}
        >
          {locale}
        </Button>
      </div>
    </header>
  )
}
