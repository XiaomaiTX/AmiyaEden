import { PageHeader, PageSection, FilterActions } from '@/components/ui/page-layout'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { DataTable, DEFAULT_LEDGER_PAGE_SIZE } from '@/components/ui/data-table'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { listAuditEvents } from '@/api/generated/client'
import { unwrapContract } from '@/api/response'
import { useCorpCapability } from '@/hooks/use-corp-capability'
import { FormDialog } from '@/components/ui/form-dialog'
import { formatDateTime, getErrorMessage } from './shop-page-utils'
import { useI18n } from '@/i18n'
import { getAuditActionLabel, getAuditCategoryLabel } from '@/lib/audit-labels'
import type {
  AuditEvent,
  AuditEventSearchInput as AuditEventSearchParams,
} from '@/api/generated/client'

type AuditTab = 'events' | 'exports'

const defaultSearchDraft: AuditEventSearchParams = {
  current: 1,
  size: DEFAULT_LEDGER_PAGE_SIZE,
  start_date: '',
  end_date: '',
  category: '',
  action: '',
  actor_user_id: undefined,
  target_user_id: undefined,
  result: undefined,
  request_id: '',
  resource_id: '',
  keyword: '',
}

const categoryOptions = [
  'permission',
  'fuxi_wallet',
  'corporation_ledger',
  'config',
  'approval',
  'task_ops',
  'security',
  'user_admin',
  'ticket_admin',
  'content_admin',
  'mumble',
  'system',
  'corporation_admissions',
  'blacklist',
] as const

export function SystemAuditPage() {
  const { t } = useI18n()
  const { hasCapability } = useCorpCapability()
  // Export capability gate — surfaces the missing capability explicitly so
  // the exports tab isn't a silent dead end.
  const canExport = hasCapability('system.audit.export')
  const [activeTab, setActiveTab] = useState<AuditTab>('events')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [rows, setRows] = useState<AuditEvent[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_LEDGER_PAGE_SIZE)
  const [searchDraft, setSearchDraft] = useState<AuditEventSearchParams>(defaultSearchDraft)
  const [searchState, setSearchState] = useState<AuditEventSearchParams>(defaultSearchDraft)
  const [detailOpen, setDetailOpen] = useState(false)
  const [currentEvent, setCurrentEvent] = useState<AuditEvent | null>(null)

  const request = useRef(0)

  const loadData = useCallback(async () => {
    const current = ++request.current
    setLoading(true)
    setError(null)
    try {
      const response = await unwrapContract(
        listAuditEvents({ ...searchState, current: page, size: pageSize }),
        'fetch audit events failed'
      )
      if (current !== request.current) return
      setRows(response.list ?? [])
      setTotal(response.total ?? 0)
    } catch (caughtError) {
      if (current !== request.current) return
      setError(getErrorMessage(caughtError, t('auditAdmin.messages.loadFailed')))
      setRows([])
      setTotal(0)
    } finally {
      if (current === request.current) setLoading(false)
    }
  }, [page, pageSize, searchState, t])

  useEffect(() => {
    const generation = request
    const timer = window.setTimeout(() => void loadData(), 0)
    return () => {
      window.clearTimeout(timer)
      generation.current++
    }
  }, [loadData])

  const applySearch = () => {
    setPage(1)
    setSearchState({
      ...searchDraft,
      actor_user_id: normalizeNumber(searchDraft.actor_user_id),
      target_user_id: normalizeNumber(searchDraft.target_user_id),
    })
  }

  const filtered = Object.keys(defaultSearchDraft).some((key) => {
    const field = key as keyof AuditEventSearchParams
    return searchState[field] !== defaultSearchDraft[field]
  })

  const resetSearch = () => {
    setSearchDraft(defaultSearchDraft)
    setSearchState(defaultSearchDraft)
    setPage(1)
  }

  const openDetail = (row: AuditEvent) => {
    setCurrentEvent(row)
    setDetailOpen(true)
  }

  return (
    <section className="space-y-4">
      <PageHeader title={t('auditAdmin.title')} description={t('auditAdmin.subtitle')} />

      <Tabs
        selectedKey={activeTab}
        onSelectionChange={(key) => setActiveTab(key as typeof activeTab)}
        className="min-w-0 gap-4"
      >
        <TabsList
          variant="line"
          aria-label={t('auditAdmin.title')}
          className="max-w-full flex-wrap justify-start group-data-horizontal/tabs:h-auto"
        >
          <TabsTrigger id="events">{t('auditAdmin.tabs.events')}</TabsTrigger>
          <TabsTrigger id="exports">{t('auditAdmin.tabs.exports')}</TabsTrigger>
        </TabsList>
        <TabsContent key={activeTab} id={activeTab} className="min-w-0 space-y-4">
          {activeTab === 'events' ? (
            <div className="space-y-4">
              <PageSection>
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                  <label className="space-y-2">
                    <span className="text-sm text-muted-foreground">
                      {t('auditAdmin.filters.startDate')}
                    </span>
                    <Input
                      type="date"
                      value={searchDraft.start_date ?? ''}
                      onChange={(event) =>
                        setSearchDraft((current) => ({
                          ...current,
                          start_date: event.target.value,
                        }))
                      }
                    />
                  </label>
                  <label className="space-y-2">
                    <span className="text-sm text-muted-foreground">
                      {t('auditAdmin.filters.endDate')}
                    </span>
                    <Input
                      type="date"
                      value={searchDraft.end_date ?? ''}
                      onChange={(event) =>
                        setSearchDraft((current) => ({ ...current, end_date: event.target.value }))
                      }
                    />
                  </label>
                  <label className="space-y-2">
                    <span className="text-sm text-muted-foreground">
                      {t('auditAdmin.filters.category')}
                    </span>
                    <Select
                      className="w-full"
                      selectedKey={String(searchDraft.category ?? '')}
                      onSelectionChange={(key) =>
                        ((value) => setSearchDraft((current) => ({ ...current, category: value })))(
                          String(key)
                        )
                      }
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem id="">{t('common.all')}</SelectItem>
                        {categoryOptions.map((value) => (
                          <SelectItem key={value} id={String(value ?? '')}>
                            {t(`auditAdmin.categories.${value}`)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </label>
                  <label className="space-y-2">
                    <span className="text-sm text-muted-foreground">
                      {t('auditAdmin.filters.result')}
                    </span>
                    <Select
                      className="w-full"
                      selectedKey={String(searchDraft.result ?? '')}
                      onSelectionChange={(key) =>
                        ((value) =>
                          setSearchDraft((current) => ({
                            ...current,
                            result: value ? (value as 'success' | 'failed') : undefined,
                          })))(String(key))
                      }
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem id="">{t('common.all')}</SelectItem>
                        <SelectItem id="success">{t('auditAdmin.results.success')}</SelectItem>
                        <SelectItem id="failed">{t('auditAdmin.results.failed')}</SelectItem>
                      </SelectContent>
                    </Select>
                  </label>
                  <label className="space-y-2">
                    <span className="text-sm text-muted-foreground">
                      {t('auditAdmin.filters.action')}
                    </span>
                    <Input
                      value={searchDraft.action ?? ''}
                      onChange={(event) =>
                        setSearchDraft((current) => ({ ...current, action: event.target.value }))
                      }
                    />
                  </label>
                  <label className="space-y-2">
                    <span className="text-sm text-muted-foreground">
                      {t('auditAdmin.filters.actorUserId')}
                    </span>
                    <Input
                      type="number"
                      value={searchDraft.actor_user_id ?? ''}
                      onChange={(event) =>
                        setSearchDraft((current) => ({
                          ...current,
                          actor_user_id: event.target.value
                            ? Number(event.target.value)
                            : undefined,
                        }))
                      }
                    />
                  </label>
                  <label className="space-y-2">
                    <span className="text-sm text-muted-foreground">
                      {t('auditAdmin.filters.targetUserId')}
                    </span>
                    <Input
                      type="number"
                      value={searchDraft.target_user_id ?? ''}
                      onChange={(event) =>
                        setSearchDraft((current) => ({
                          ...current,
                          target_user_id: event.target.value
                            ? Number(event.target.value)
                            : undefined,
                        }))
                      }
                    />
                  </label>
                  <label className="space-y-2">
                    <span className="text-sm text-muted-foreground">
                      {t('auditAdmin.filters.keyword')}
                    </span>
                    <Input
                      value={searchDraft.keyword ?? ''}
                      onChange={(event) =>
                        setSearchDraft((current) => ({ ...current, keyword: event.target.value }))
                      }
                      placeholder={t('auditAdmin.placeholders.keyword')}
                    />
                  </label>
                  <label className="space-y-2">
                    <span className="text-sm text-muted-foreground">
                      {t('auditAdmin.filters.requestId')}
                    </span>
                    <Input
                      value={searchDraft.request_id ?? ''}
                      onChange={(event) =>
                        setSearchDraft((current) => ({
                          ...current,
                          request_id: event.target.value,
                        }))
                      }
                      placeholder={t('auditAdmin.placeholders.requestId')}
                    />
                  </label>
                  <label className="space-y-2">
                    <span className="text-sm text-muted-foreground">
                      {t('auditAdmin.filters.resourceId')}
                    </span>
                    <Input
                      value={searchDraft.resource_id ?? ''}
                      onChange={(event) =>
                        setSearchDraft((current) => ({
                          ...current,
                          resource_id: event.target.value,
                        }))
                      }
                    />
                  </label>
                </div>

                <FilterActions className="mt-4 gap-2">
                  <Button type="button" onClick={applySearch}>
                    {t('common.search')}
                  </Button>
                  <Button type="button" variant="outline" onClick={resetSearch}>
                    {t('common.reset')}
                  </Button>
                </FilterActions>
              </PageSection>

              <DataTable
                enableColumnSettings
                onRefresh={loadData}
                variant="ledger"
                ariaLabel={t('auditAdmin.tabs.events')}
                data={rows}
                getRowId={(row) => String(row.event_id)}
                loading={loading}
                error={error}
                loadingText={t('auditAdmin.messages.loading')}
                emptyText={t('common.empty')}
                onRetry={loadData}
                onClearFilters={filtered ? resetSearch : undefined}
                columns={[
                  {
                    id: 'number',
                    header: '#',
                    cell: ({ row }) => (page - 1) * pageSize + row.index + 1,
                  },
                  {
                    accessorKey: 'occurred_at',
                    header: t('auditAdmin.columns.time'),
                    cell: ({ row }) => formatDateTime(row.original.occurred_at),
                  },
                  {
                    accessorKey: 'category',
                    header: t('auditAdmin.columns.category'),
                    cell: ({ row }) => getAuditCategoryLabel(t, row.original.category),
                  },
                  {
                    accessorKey: 'action',
                    header: t('auditAdmin.columns.action'),
                    cell: ({ row: { original: row } }) => (
                      <span title={row.action}>
                        {getAuditActionLabel(t, row.action, row.category)}
                      </span>
                    ),
                  },
                  {
                    accessorKey: 'actor_user_id',
                    header: t('auditAdmin.columns.actorUserId'),
                    cell: ({ row }) => row.original.actor_user_id || '-',
                  },
                  {
                    accessorKey: 'target_user_id',
                    header: t('auditAdmin.columns.targetUserId'),
                    cell: ({ row }) => row.original.target_user_id || '-',
                  },
                  {
                    accessorKey: 'result',
                    header: t('auditAdmin.columns.result'),
                    cell: ({ row }) => (
                      <Badge
                        variant={row.original.result === 'success' ? 'success' : 'destructive'}
                      >
                        {t(`auditAdmin.results.${row.original.result}`)}
                      </Badge>
                    ),
                  },
                  {
                    accessorKey: 'request_id',
                    header: t('auditAdmin.columns.requestId'),
                    cell: ({ row }) => row.original.request_id || '-',
                  },
                  {
                    id: 'detail',
                    header: t('common.operation'),
                    cell: ({ row }) => (
                      <Button size="sm" variant="outline" onPress={() => openDetail(row.original)}>
                        {t('auditAdmin.actions.detail')}
                      </Button>
                    ),
                  },
                ]}
                pagination={{
                  page,
                  pageSize,
                  total,
                  onPageChange: setPage,
                  onPageSizeChange: (size) => {
                    setPageSize(size)
                    setPage(1)
                  },
                  previousLabel: t('welfareMy.pagination.prev'),
                  nextLabel: t('welfareMy.pagination.next'),
                  pageSizeLabel: t('welfareMy.pageSize'),
                }}
              />
            </div>
          ) : (
            <PageSection>
              <h2 className="text-base font-semibold">{t('auditAdmin.tabs.exports')}</h2>
              <p className="mt-2 text-sm text-muted-foreground">
                {t('auditAdmin.export.unavailableDescription')}
              </p>
              {!canExport ? (
                <p className="mt-2 text-sm text-warning">
                  {t('auditAdmin.export.capabilityRequiredDescription')}
                </p>
              ) : null}
            </PageSection>
          )}
        </TabsContent>
      </Tabs>

      <FormDialog
        open={detailOpen}
        title={t('auditAdmin.detailTitle')}
        onClose={() => setDetailOpen(false)}
        closeLabel={t('common.close')}
        widthClass="w-full sm:max-w-3xl"
      >
        {currentEvent ? (
          <div className="space-y-4 text-sm">
            <div className="grid gap-3 md:grid-cols-2">
              <KeyValue label={t('auditAdmin.columns.eventId')} value={currentEvent.event_id} />
              <KeyValue
                label={t('auditAdmin.columns.time')}
                value={formatDateTime(currentEvent.occurred_at)}
              />
              <KeyValue
                label={t('auditAdmin.columns.category')}
                value={`${getAuditCategoryLabel(t, currentEvent.category)} (${currentEvent.category})`}
              />
              <KeyValue
                label={t('auditAdmin.columns.action')}
                value={`${getAuditActionLabel(t, currentEvent.action, currentEvent.category)} (${currentEvent.action})`}
              />
              <KeyValue
                label={t('auditAdmin.columns.actorUserId')}
                value={currentEvent.actor_user_id || '-'}
              />
              <KeyValue
                label={t('auditAdmin.columns.targetUserId')}
                value={currentEvent.target_user_id || '-'}
              />
              <KeyValue
                label={t('auditAdmin.columns.requestId')}
                value={currentEvent.request_id || '-'}
              />
              <KeyValue
                label={t('auditAdmin.columns.resourceId')}
                value={currentEvent.resource_id || '-'}
              />
              <KeyValue label={t('auditAdmin.columns.ip')} value={currentEvent.ip || '-'} />
              <KeyValue
                label={t('auditAdmin.columns.userAgent')}
                value={currentEvent.user_agent || '-'}
              />
            </div>

            <div className="rounded-lg border bg-muted/20 p-4">
              <div className="text-sm font-medium">{t('auditAdmin.columns.details')}</div>
              <pre className="mt-3 overflow-x-auto whitespace-pre-wrap break-words text-xs leading-6">
                {prettyDetails(currentEvent.details_json)}
              </pre>
            </div>
          </div>
        ) : null}
      </FormDialog>
    </section>
  )
}

function normalizeNumber(value: number | undefined) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined
}

function prettyDetails(raw: string) {
  if (!raw) {
    return '{}'
  }

  try {
    return JSON.stringify(JSON.parse(raw), null, 2)
  } catch {
    return raw
  }
}

function KeyValue({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-lg border bg-muted/20 px-3 py-2">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 break-all text-sm font-medium">{value}</div>
    </div>
  )
}
