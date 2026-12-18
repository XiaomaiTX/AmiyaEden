import { TablePagination } from '@/components/ui/table-pagination'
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
    <div className="p-2">
      <TablePagination
        ariaLabel={label}
        showRange
        page={page}
        pageSize={size}
        total={total}
        onPageChange={onPage}
        loading={disabled}
        previousLabel={t('businessList.previous')}
        nextLabel={t('businessList.next')}
      />
    </div>
  )
}
