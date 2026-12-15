/* eslint-disable react-refresh/only-export-components */
import type { ReactNode } from 'react'
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { cn } from '@/lib/utils'

export function getErrorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback
}

export function formatDateTime(value: string | null | undefined) {
  if (!value) {
    return '-'
  }

  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString()
}

const coinFormatter = new Intl.NumberFormat('en-US')

export function formatCoin(value: number | null | undefined) {
  if (value === null || value === undefined) {
    return '-'
  }

  return coinFormatter.format(value)
}

export function formatSignedCoin(value: number | null | undefined) {
  if (value === null || value === undefined) {
    return '-'
  }

  const prefix = value > 0 ? '+' : ''
  return `${prefix}${formatCoin(value)}`
}

export function formatContact(
  t: (key: string, vars?: Record<string, string | number>) => string,
  qq: string,
  discordId: string
) {
  if (qq) return `${t('common.qq')}: ${qq}`
  if (discordId) return `${t('common.discord')}: ${discordId}`
  return '-'
}

export function getLimitPeriodLabel(
  t: (key: string, vars?: Record<string, string | number>) => string,
  value: string
) {
  const key = `shop.period.${value}`
  const translated = t(key)
  return translated === key ? value : translated
}

export function productStatusVariant(status: number): 'success' | 'destructive' {
  return status === 1
    ? 'success'
    : 'destructive'
}

export function orderStatusVariant(status: string) {
  switch (status) {
    case 'requested':
      return 'warning'
    case 'delivered':
      return 'success'
    case 'rejected':
      return 'destructive'
    default:
      return 'muted'
  }
}

export function refTypeVariant(value: string) {
  switch (value) {
    case 'shop_purchase':
      return 'info'
    case 'shop_refund':
      return 'warning'
    default:
      return 'muted'
  }
}

export function ShopDialog({
  open,
  title,
  description,
  children,
  footer,
  onClose,
  closeLabel,
  widthClass = 'w-full sm:max-w-lg',
  scrollable = true,
}: {
  open: boolean
  title: string
  description?: string
  children: ReactNode
  footer?: ReactNode
  onClose: () => void
  closeLabel: string
  widthClass?: string
  scrollable?: boolean
}) {
  return (
    <Dialog
      aria-label={closeLabel}
      isOpen={open}
      onOpenChange={(nextOpen) => !nextOpen && onClose()}
      className={cn('w-full', widthClass)}
    >
      <div
        className={cn(
          scrollable && 'max-h-[calc(100vh-2rem)] overflow-y-auto',
          'w-full'
        )}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        <div className="space-y-4">{children}</div>
        {footer ? <DialogFooter>{footer}</DialogFooter> : null}
      </div>
    </Dialog>
  )
}
