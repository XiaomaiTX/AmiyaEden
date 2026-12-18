import { useI18n } from '@/i18n'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
export interface DataTablePagination {
  page: number
  pageSize: number
  total: number
  /** Some endpoints can return a short final page before their total is refreshed. */
  hasNextPage?: boolean
  onPageChange: (page: number) => void
  onPageSizeChange?: (pageSize: number) => void
  pageSizeOptions?: number[]
  previousLabel?: string
  nextLabel?: string
  pageSizeLabel?: string
}

export function TablePagination({
  loading,
  ariaLabel,
  showRange,
  ...pagination
}: DataTablePagination & { loading?: boolean; ariaLabel?: string; showRange?: boolean }) {
  const { t } = useI18n()
  const pageCount = Math.max(1, Math.ceil(pagination.total / pagination.pageSize))
  const pageSizeOptions = pagination.pageSizeOptions ?? [10, 20, 50, 100, 200]
  return (
    <nav
      aria-label={ariaLabel}
      className="flex min-w-0 flex-wrap items-center justify-between gap-3 text-sm"
    >
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <span aria-live="polite">
          {showRange
            ? t('businessList.range', {
                from: Math.min(pagination.total, (pagination.page - 1) * pagination.pageSize + 1),
                to: Math.min(pagination.total, pagination.page * pagination.pageSize),
                total: pagination.total,
              })
            : t('common.recordCount', { count: pagination.total })}
        </span>
        {pagination.onPageSizeChange && pageSizeOptions.length > 1 && (
          <>
            <span>{pagination.pageSizeLabel ?? t('common.pageSize')}</span>
            <Select
              isDisabled={loading}
              selectedKey={String(pagination.pageSize ?? '')}
              onSelectionChange={(key) => pagination.onPageSizeChange?.(Number(key))}
              aria-label={pagination.pageSizeLabel ?? t('common.pageSize')}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {pageSizeOptions.map((size) => (
                  <SelectItem key={size} id={String(size ?? '')}>
                    {size}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          isDisabled={pagination.page <= 1 || loading}
          onClick={() => pagination.onPageChange(pagination.page - 1)}
        >
          {pagination.previousLabel ?? t('common.previous')}
        </Button>
        <span className="text-sm text-muted-foreground">
          {pagination.page} / {pageCount}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          isDisabled={pagination.page >= pageCount || pagination.hasNextPage === false || loading}
          onClick={() => pagination.onPageChange(pagination.page + 1)}
        >
          {pagination.nextLabel ?? t('common.next')}
        </Button>
      </div>
    </nav>
  )
}
