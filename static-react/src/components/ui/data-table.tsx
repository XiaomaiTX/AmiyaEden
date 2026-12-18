import { useI18n } from '@/i18n'
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type OnChangeFn,
  type RowSelectionState,
  type SortingState,
} from '@tanstack/react-table'
import { Button } from '@/components/ui/button'
import { TablePagination, type DataTablePagination } from '@/components/ui/table-pagination'
import { TableToolbar } from '@/components/ui/table-toolbar'
import { EmptyState } from '@/components/ui/page-layout'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'

export type { DataTablePagination } from '@/components/ui/table-pagination'
export const DEFAULT_LEDGER_PAGE_SIZE = 200

interface DataTableProps<TData> {
  columns: ColumnDef<TData, unknown>[]
  data: TData[]
  getRowId?: (row: TData) => string
  ariaLabel?: string
  enableColumnSettings?: boolean
  onRefresh?: () => void
  onRetry?: () => void
  onClearFilters?: () => void
  loading?: boolean
  error?: string | null
  loadingText: string
  emptyText: string
  pagination?: DataTablePagination
  sorting?: SortingState
  onSortingChange?: OnChangeFn<SortingState>
  rowSelection?: RowSelectionState
  onRowSelectionChange?: OnChangeFn<RowSelectionState>
  variant?: 'default' | 'ledger'
}

export function DataTable<TData>({
  columns,
  data,
  getRowId,
  ariaLabel,
  onRetry,
  enableColumnSettings,
  onRefresh,
  onClearFilters,
  loading = false,
  error,
  loadingText,
  emptyText,
  pagination,
  sorting,
  onSortingChange,
  rowSelection,
  onRowSelectionChange,
  variant = 'default',
}: DataTableProps<TData>) {
  const { t } = useI18n()
  const showColumnSettings = enableColumnSettings ?? Boolean(pagination)
  // TanStack Table intentionally exposes mutable callback APIs; React Compiler skips this hook.
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data,
    columns,
    getRowId,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: Boolean(pagination),
    manualSorting: Boolean(onSortingChange),
    enableSorting: Boolean(onSortingChange),
    onSortingChange,
    onRowSelectionChange,
    state: {
      sorting: sorting ?? [],
      rowSelection: rowSelection ?? {},
    },
  })

  return (
    <div className={variant === 'ledger' ? 'min-w-0 space-y-3' : 'min-w-0 space-y-4'}>
      {(showColumnSettings || onRefresh) && (
        <TableToolbar
          table={table}
          enableColumnSettings={showColumnSettings}
          onRefresh={onRefresh}
          loading={loading}
        />
      )}
      <div className="min-w-0 border">
        <Table aria-label={ariaLabel ?? t('common.dataTable')}>
          <TableHeader className="bg-muted/50">
            {table.getHeaderGroups().flatMap((headerGroup) =>
              headerGroup.headers.map((header, index) => (
                <TableHead
                  key={header.id}
                  id={header.id}
                  isRowHeader={index === 0}
                  className="whitespace-nowrap px-3 py-2 text-left font-medium"
                  style={{ width: header.getSize() }}
                >
                  {header.isPlaceholder ? null : onSortingChange && header.column.getCanSort() ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="-ml-2 h-7 gap-1 px-2"
                      onPress={header.column.getToggleSortingHandler()}
                    >
                      {flexRender(header.column.columnDef.header, header.getContext())}
                      <span aria-hidden="true">
                        {header.column.getIsSorted() === 'asc'
                          ? '↑'
                          : header.column.getIsSorted() === 'desc'
                            ? '↓'
                            : '↕'}
                      </span>
                    </Button>
                  ) : (
                    flexRender(header.column.columnDef.header, header.getContext())
                  )}
                </TableHead>
              ))
            )}
          </TableHeader>
          <TableBody>
            {loading || error || table.getRowModel().rows.length === 0 ? (
              <TableRow id="empty">
                <TableCell
                  className="py-8 text-center text-muted-foreground"
                  colSpan={table.getVisibleLeafColumns().length}
                >
                  {loading ? (
                    <span role="status">{loadingText}</span>
                  ) : error ? (
                    <div
                      role="alert"
                      className="flex flex-wrap items-center justify-center gap-2 text-destructive"
                    >
                      {error}
                      {onRetry && (
                        <Button variant="outline" onPress={onRetry}>
                          {t('common.retry')}
                        </Button>
                      )}
                    </div>
                  ) : (
                    <EmptyState className="p-0">
                      {emptyText}
                      {onClearFilters && (
                        <Button variant="outline" onPress={onClearFilters}>
                          {t('common.clearFilters')}
                        </Button>
                      )}
                    </EmptyState>
                  )}
                </TableCell>
              </TableRow>
            ) : (
              table.getRowModel().rows.map((row) => (
                <TableRow key={row.id} id={row.id}>
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id}>
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {pagination && (
        <TablePagination
          {...pagination}
          loading={loading}
          ariaLabel={ariaLabel}
          pageSizeOptions={
            pagination.pageSizeOptions ??
            (variant === 'ledger' ? [DEFAULT_LEDGER_PAGE_SIZE] : undefined)
          }
        />
      )}
    </div>
  )
}

export type { ColumnDef, SortingState }
