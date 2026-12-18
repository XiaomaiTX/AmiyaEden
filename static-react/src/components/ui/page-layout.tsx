import { ChevronDown } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { useI18n } from '@/i18n'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib/utils'

type Block = ComponentProps<'div'>
type Heading = {
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
  className?: string
}

export function PageContainer({ className, ...props }: Block) {
  return (
    <div {...props} className={cn('mx-auto w-full min-w-0 max-w-[96rem] text-sm', className)} />
  )
}

export function PageHeader({ title, description, actions, className }: Heading) {
  return (
    <header className={cn('flex flex-wrap items-center justify-between gap-3', className)}>
      <div className="min-w-0 max-w-full space-y-1 wrap-anywhere">
        <h1 className="text-xl leading-7 font-semibold">{title}</h1>
        {description && <div className="text-sm text-muted-foreground">{description}</div>}
      </div>
      {actions && <FilterActions>{actions}</FilterActions>}
    </header>
  )
}

export function PageSection({ className, ...props }: Block) {
  return (
    <div
      {...props}
      className={cn('min-w-0 border bg-card p-4 text-sm text-card-foreground', className)}
    />
  )
}

export function FilterBar({ className, ...props }: Block) {
  return (
    <div
      {...props}
      className={cn(
        'flex min-w-0 flex-wrap items-end gap-3 *:max-w-full [&>label]:min-w-0 [&>label.space-y-1]:grid [&>label.space-y-1]:gap-1 [&>label.space-y-1>*]:mb-0',
        className
      )}
    />
  )
}

export function FilterActions({ className, ...props }: Block) {
  return (
    <div {...props} className={cn('flex max-w-full flex-wrap items-center gap-2', className)} />
  )
}

export function FormSection({
  title,
  description,
  children,
  className,
  ...props
}: Omit<Block, 'title'> & Partial<Omit<Heading, 'actions'>>) {
  return (
    <PageSection {...props} className={cn('space-y-4', className)}>
      {(title || description) && (
        <div className="space-y-1">
          {title && <h2 className="text-base font-semibold">{title}</h2>}
          {description && <div className="text-sm text-muted-foreground">{description}</div>}
        </div>
      )}
      {children}
    </PageSection>
  )
}

export function StatCard({
  label,
  value,
  description,
  className,
}: {
  label: ReactNode
  value: ReactNode
  description?: ReactNode
  className?: string
}) {
  return (
    <PageSection className={cn('space-y-1 wrap-anywhere', className)}>
      <div className="text-sm text-muted-foreground">{label}</div>
      <div className="text-xl font-semibold tabular-nums">{value}</div>
      {description && <div className="text-xs text-muted-foreground">{description}</div>}
    </PageSection>
  )
}

export function EmptyState({ className, ...props }: Block) {
  return (
    <div
      {...props}
      className={cn(
        'flex flex-wrap items-center justify-center gap-2 px-4 py-8 text-center text-sm text-muted-foreground',
        className
      )}
    />
  )
}

export function AdvancedFilters({ children, count }: { children: ReactNode; count: number }) {
  const { t } = useI18n()
  return (
    <Collapsible>
      <CollapsibleTrigger className="flex min-h-8 items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground aria-expanded:[&>svg]:rotate-180">
        {t('common.advancedFilters')}
        {count > 0 && (
          <span className="bg-secondary px-1.5 text-secondary-foreground">{count}</span>
        )}
        <ChevronDown className="size-4" />
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-2">{children}</CollapsibleContent>
    </Collapsible>
  )
}
