import userEvent from '@testing-library/user-event'
import { fireEvent, render, screen } from '@testing-library/react'
import { DataTable, type ColumnDef } from '@/components/ui/data-table'

type Row = { id: number; name: string }
const columns: ColumnDef<Row, unknown>[] = [{ accessorKey: 'name', header: 'Name' }]

describe('DataTable', () => {
  test('changes the visible headers and cells together, restores defaults and delegates refresh', async () => {
    const user = userEvent.setup()
    const refresh = vi.fn()
    render(
      <DataTable<Row>
        columns={[...columns, { accessorKey: 'id', header: 'ID' }]}
        data={[{ id: 42, name: 'Amiya' }]}
        loadingText="Loading"
        emptyText="Empty"
        enableColumnSettings
        onRefresh={refresh}
      />
    )
    await user.click(screen.getByRole('button', { name: '列设置' }))
    await user.click(await screen.findByRole('menuitemcheckbox', { name: 'ID' }))
    await user.keyboard('{Escape}')
    expect(screen.queryByText('42')).not.toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: 'ID' })).not.toBeInTheDocument()
    expect(screen.getByText('Amiya')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '恢复默认列' }))
    expect(screen.getByText('42')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '刷新' }))
    expect(refresh).toHaveBeenCalledOnce()
  })
  test('renders rows and delegates server pagination', () => {
    const onPageChange = vi.fn()
    render(
      <DataTable
        columns={columns}
        data={[{ id: 1, name: 'Amiya' }]}
        getRowId={(row) => String(row.id)}
        loadingText="Loading"
        emptyText="Empty"
        pagination={{
          page: 2,
          pageSize: 10,
          total: 30,
          onPageChange,
          onPageSizeChange: vi.fn(),
          previousLabel: 'Previous',
          nextLabel: 'Next',
          pageSizeLabel: 'Page size',
        }}
      />
    )

    expect(screen.getByText('Amiya')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(onPageChange).toHaveBeenCalledWith(3)
  })

  test('prioritizes loading and error states over the empty state', () => {
    const { rerender } = render(
      <DataTable
        columns={columns}
        data={[]}
        loading
        error="Failed"
        loadingText="Loading"
        emptyText="Empty"
      />
    )
    expect(screen.getByText('Loading')).toBeInTheDocument()

    rerender(
      <DataTable
        columns={columns}
        data={[]}
        error="Failed"
        loadingText="Loading"
        emptyText="Empty"
      />
    )
    expect(screen.getByText('Failed')).toBeInTheDocument()
  })

  test('delegates sorting changes for sortable server-side columns', () => {
    const onSortingChange = vi.fn()
    render(
      <DataTable
        columns={columns}
        data={[{ id: 1, name: 'Amiya' }]}
        loadingText="Loading"
        emptyText="Empty"
        sorting={[]}
        onSortingChange={onSortingChange}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Name' }))
    expect(onSortingChange).toHaveBeenCalledOnce()
  })

  test('uses the ledger page-size preset when no page options are supplied', () => {
    render(
      <DataTable
        columns={columns}
        data={[]}
        loadingText="Loading"
        emptyText="Empty"
        variant="ledger"
        pagination={{
          page: 1,
          pageSize: 200,
          total: 0,
          onPageChange: vi.fn(),
          onPageSizeChange: vi.fn(),
          previousLabel: 'Previous',
          nextLabel: 'Next',
          pageSizeLabel: 'Page size',
        }}
      />
    )

    expect(screen.queryByRole('button', { name: /Page size/ })).not.toBeInTheDocument()
    expect(screen.getByText('共 0 条')).toBeInTheDocument()
  })

  test('distinguishes retry from clearing an empty filter', () => {
    const props = {
      columns,
      data: [],
      loadingText: 'Loading',
      emptyText: 'Empty',
      onRetry: vi.fn(),
      onClearFilters: vi.fn(),
      ariaLabel: 'Journal',
    }
    const { rerender } = render(<DataTable {...props} error="Failed" />)
    expect(screen.getByRole('alert')).toHaveTextContent('Failed')
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(props.onRetry).toHaveBeenCalledOnce()
    rerender(<DataTable {...props} />)
    fireEvent.click(screen.getByRole('button', { name: '清除筛选' }))
    expect(props.onClearFilters).toHaveBeenCalledOnce()
  })
})
