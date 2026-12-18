import { getErrorMessage } from '@/lib/ui-error'
import { TablePagination } from '@/components/ui/table-pagination'
import { FilterBar, PageHeader, PageSection } from '@/components/ui/page-layout'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from '@/components/ui/table'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { listMyTickets } from '@/api/generated/client'
import { unwrapContract } from '@/api/response'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useI18n } from '@/i18n'
import type { TicketRecord as TicketItem, TicketStatus } from '@/api/generated/client'

function formatTime(value: string) {
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString()
}

function statusTone(status: TicketStatus) {
  switch (status) {
    case 'pending':
      return 'bg-warning/10 text-warning'
    case 'in_progress':
      return 'bg-info/10 text-info'
    case 'completed':
      return 'bg-success/10 text-success-foreground'
    default:
      return 'bg-muted text-muted-foreground'
  }
}

function statusLabel(t: ReturnType<typeof useI18n>['t'], status: TicketStatus) {
  return t(`ticketMyTickets.statuses.${status}`)
}

export function TicketMyTicketsPage() {
  const { t } = useI18n()
  const navigate = useNavigate()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [statusFilter, setStatusFilter] = useState('')
  const [appliedStatusFilter, setAppliedStatusFilter] = useState('')
  const [tickets, setTickets] = useState<TicketItem[]>([])
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [total, setTotal] = useState(0)

  useEffect(() => {
    let cancelled = false

    const loadData = async () => {
      setLoading(true)
      setError(null)

      try {
        const response = await unwrapContract(
          listMyTickets({
            current: page,
            size: pageSize,
            status: (appliedStatusFilter || undefined) as TicketStatus | undefined,
          }),
          'list my tickets failed'
        )

        if (cancelled) {
          return
        }

        setTickets(response.list ?? [])
        setTotal(response.total ?? 0)
        setPage(response.page ?? page)
        setPageSize(response.pageSize ?? pageSize)
      } catch (caughtError) {
        if (!cancelled) {
          setError(getErrorMessage(caughtError, t('ticketMyTickets.loadFailed')))
          setTickets([])
          setTotal(0)
        }
      } finally {
        if (!cancelled) {
          setLoading(false)
        }
      }
    }

    void loadData()

    return () => {
      cancelled = true
    }
  }, [appliedStatusFilter, page, pageSize, t])

  const handleSearch = () => {
    setAppliedStatusFilter(statusFilter)
    setPage(1)
  }

  const goCreate = () => navigate('/ticket/create')
  const goDetail = (id: number) => navigate(`/ticket/detail/${id}`)

  return (
    <section className="space-y-4">
      <PageHeader
        title={t('ticketMyTickets.title')}
        description={t('ticketMyTickets.subtitle')}
        actions={
          <Button type="button" onClick={goCreate}>
            {t('ticketMyTickets.createTicket')}
          </Button>
        }
      />
      <PageSection>
        <FilterBar>
          <label className="space-y-1">
            <span className="text-sm text-muted-foreground">
              {t('ticketMyTickets.filters.status')}
            </span>
            <Select
              selectedKey={String(statusFilter ?? '')}
              onSelectionChange={(key) => ((value) => setStatusFilter(value))(String(key))}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem id="">{t('ticketMyTickets.allStatuses')}</SelectItem>
                <SelectItem id="pending">{statusLabel(t, 'pending')}</SelectItem>
                <SelectItem id="in_progress">{statusLabel(t, 'in_progress')}</SelectItem>
                <SelectItem id="completed">{statusLabel(t, 'completed')}</SelectItem>
              </SelectContent>
            </Select>
          </label>

          <Button type="button" onClick={handleSearch}>
            {t('common.search')}
          </Button>
        </FilterBar>
      </PageSection>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {loading ? (
        <p className="text-sm text-muted-foreground">{t('ticketMyTickets.loading')}</p>
      ) : null}

      <div className="overflow-hidden rounded-lg border bg-card">
        <div className="border-b px-4 py-3 text-sm font-medium">
          {t('ticketMyTickets.title')} ({total})
        </div>
        <div className="overflow-x-auto">
          <Table className="min-w-full text-sm">
            <TableHeader>
              <TableRow className="border-b bg-muted/40 text-left">
                <TableHead className="px-3 py-2">{t('ticketMyTickets.columns.id')}</TableHead>
                <TableHead className="px-3 py-2">{t('ticketMyTickets.columns.title')}</TableHead>
                <TableHead className="px-3 py-2">{t('ticketMyTickets.columns.status')}</TableHead>
                <TableHead className="px-3 py-2">
                  {t('ticketMyTickets.columns.updatedAt')}
                </TableHead>
                <TableHead className="px-3 py-2">{t('ticketMyTickets.columns.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tickets.map((ticket) => (
                <TableRow key={ticket.id} className="border-b">
                  <TableCell className="px-3 py-2">{ticket.id}</TableCell>
                  <TableCell className="px-3 py-2">
                    <div className="font-medium">{ticket.title}</div>
                    <div className="line-clamp-2 text-xs text-muted-foreground">
                      {ticket.description}
                    </div>
                  </TableCell>
                  <TableCell className="px-3 py-2">
                    <Badge className={statusTone(ticket.status)}>
                      {statusLabel(t, ticket.status)}
                    </Badge>
                  </TableCell>
                  <TableCell className="px-3 py-2">{formatTime(ticket.updated_at)}</TableCell>
                  <TableCell className="px-3 py-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => goDetail(ticket.id)}
                    >
                      {t('ticketMyTickets.viewDetail')}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
              {!loading && tickets.length === 0 ? (
                <TableRow>
                  <TableCell className="px-3 py-6 text-center text-muted-foreground" colSpan={5}>
                    {t('ticketMyTickets.empty')}
                  </TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
        </div>
      </div>

      <TablePagination
        page={page}
        pageSize={pageSize}
        total={total}
        loading={loading}
        hasNextPage={tickets.length >= pageSize}
        onPageChange={setPage}
        pageSizeOptions={[10, 20, 50]}
        onPageSizeChange={(size) => {
          setPageSize(size)
          setPage(1)
        }}
      />
    </section>
  )
}
