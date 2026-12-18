import type { Table } from '@tanstack/react-table'
import { Columns3, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useI18n } from '@/i18n'

interface TableToolbarProps<T> {
  table: Table<T>
  enableColumnSettings: boolean
  loading: boolean
  onRefresh?: () => void
}

export function TableToolbar<T>({
  table,
  enableColumnSettings,
  loading,
  onRefresh,
}: TableToolbarProps<T>) {
  const { t } = useI18n()
  // Custom JSX headers may contain interactive elements. Only use plain labels in the menu.
  const choices = table.getAllLeafColumns().flatMap((column) => {
    const label = column.columnDef.header
    return column.getCanHide() && typeof label === 'string' && label.trim()
      ? [{ id: column.id, label, visible: column.getIsVisible() }]
      : []
  })
  const visible = choices.filter((item) => item.visible).map((item) => item.id)
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {enableColumnSettings && choices.length > 1 && (
        <>
          {visible.length < choices.length && (
            <Button type="button" variant="ghost" onPress={() => table.resetColumnVisibility(true)}>
              {t('common.restoreColumns')}
            </Button>
          )}
          <DropdownMenuTrigger>
            <Button type="button" variant="outline">
              <Columns3 />
              {t('common.columnSettings')}
            </Button>
            <DropdownMenu
              className="w-56"
              placement="bottom end"
              aria-label={t('common.columnSettings')}
              selectionMode="multiple"
              selectedKeys={visible}
              disallowEmptySelection
              onSelectionChange={(keys) => {
                if (keys === 'all') {
                  table.resetColumnVisibility(true)
                  return
                }
                if (!keys.size) return
                table.setColumnVisibility(
                  Object.fromEntries(choices.map(({ id }) => [id, keys.has(id)]))
                )
              }}
            >
              {choices.map(({ id, label }) => (
                <DropdownMenuItem key={id} id={id}>
                  {label}
                </DropdownMenuItem>
              ))}
            </DropdownMenu>
          </DropdownMenuTrigger>
        </>
      )}
      {onRefresh && (
        <Button type="button" variant="outline" isDisabled={loading} onPress={onRefresh}>
          <RefreshCw />
          {t('common.refresh')}
        </Button>
      )}
    </div>
  )
}
