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
