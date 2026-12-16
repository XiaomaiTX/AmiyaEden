import { Button } from '@/components/ui/button'
import { useI18n } from '@/i18n'

export function BusinessPager({
  page,
  size,
  total,
  onPage,
  label,
  disabled,
}: {
  page: number
  size: number
  total: number
  onPage: (value: number) => void
  label: string
  disabled?: boolean
}) {
  const { t } = useI18n()
  if (total <= size && page === 1) return null
  return (
    <nav aria-label={label} className="flex flex-wrap items-center justify-end gap-2 p-2 text-sm">
      <span aria-live="polite">
        {t('businessList.range', {
          from: Math.min(total, (page - 1) * size + 1),
          to: Math.min(total, page * size),
          total,
        })}
      </span>
      <Button
        variant="outline"
        type="button"
        isDisabled={disabled || page <= 1}
        onPress={() => onPage(page - 1)}
      >
        {t('businessList.previous')}
      </Button>
      <Button
        variant="outline"
        type="button"
        isDisabled={disabled || page * size >= total}
        onPress={() => onPage(page + 1)}
      >
        {t('businessList.next')}
      </Button>
    </nav>
  )
}
