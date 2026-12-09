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
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { listAuditEvents } from '@/api/generated/client'
import { unwrapContract } from '@/api/response'
import { useCorpCapability } from '@/hooks/use-corp-capability'
import { ShopDialog, formatDateTime, getErrorMessage } from './shop-page-utils'
import { useI18n } from '@/i18n'
import { getAuditActionLabel, getAuditCategoryLabel } from '@/lib/audit-labels'
import type {
  AuditEvent,
  AuditEventSearchInput as AuditEventSearchParams,
} from '@/api/generated/client'

type AuditTab = 'events' | 'exports'

const defaultSearchDraft: AuditEventSearchParams = {
  current: 1,
  size: 20,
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
  const [pageSize, setPageSize] = useState(20)
  const [searchDraft, setSearchDraft] = useState<AuditEventSearchParams>(defaultSearchDraft)
  const [searchState, setSearchState] = useState<AuditEventSearchParams>(defaultSearchDraft)
  const [detailOpen, setDetailOpen] = useState(false)
  const [currentEvent, setCurrentEvent] = useState<AuditEvent | null>(null)

  const pageCount = useMemo(() => Math.max(1, Math.ceil(total / pageSize) || 1), [pageSize, total])

  const loadData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const response = await unwrapContract(
        listAuditEvents({ ...searchState, current: page, size: pageSize }),
        'fetch audit events failed'
      )
      setRows(response.list ?? [])
      setTotal(response.total ?? 0)
      setPage(response.page ?? page)
      setPageSize(response.pageSize ?? pageSize)
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, t('auditAdmin.messages.loadFailed')))
      setRows([])
      setTotal(0)
    } finally {
      setLoading(false)
    }
  }, [page, pageSize, searchState, t])

  useEffect(() => {
    let active = true
    void (async () => {
      if (!active) {
        return
      }
      await loadData()
    })()

    return () => {
      active = false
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
      <div className="rounded-lg border bg-card p-5">
        <h1 className="text-xl font-semibold">{t('auditAdmin.title')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t('auditAdmin.subtitle')}</p>
      </div>

      <div className="flex flex-wrap gap-2 rounded-lg border bg-card p-2">
        {(
          [
            ['events', t('auditAdmin.tabs.events')],
            ['exports', t('auditAdmin.tabs.exports')],
          ] as const
        ).map(([key, label]) => (
          <Button
            key={key}
            type="button"
            variant={activeTab === key ? 'default' : 'outline'}
            onClick={() => setActiveTab(key)}
          >
            {label}
          </Button>
        ))}
      </div>

      {activeTab === 'events' ? (
        <div className="space-y-4">
          <div className="rounded-lg border bg-card p-4">
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              <label className="space-y-2">
                <span className="text-sm text-muted-foreground">
                  {t('auditAdmin.filters.startDate')}
                </span>
                <Input
                  type="date"
                  value={searchDraft.start_date ?? ''}
                  onChange={(event) =>
                    setSearchDraft((current) => ({ ...current, start_date: event.target.value }))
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
                  selectedKey={String(searchDraft.category ?? '')}
                  onSelectionChange={(key) => ((value) =>
                    setSearchDraft((current) => ({ ...current, category: value })))(String(key))}
                >
                  <SelectTrigger className="h-10 w-full">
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
                  selectedKey={String(searchDraft.result ?? '')}
                  onSelectionChange={(key) => ((value) =>
                    setSearchDraft((current) => ({
                      ...current,
                      result: value ? (value as 'success' | 'failed') : undefined,
                    })))(String(key))}
                >
                  <SelectTrigger className="h-10 w-full">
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
                      actor_user_id: event.target.value ? Number(event.target.value) : undefined,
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
                      target_user_id: event.target.value ? Number(event.target.value) : undefined,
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
                    setSearchDraft((current) => ({ ...current, request_id: event.target.value }))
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
                    setSearchDraft((current) => ({ ...current, resource_id: event.target.value }))
                  }
                />
              </label>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <Button type="button" onClick={applySearch}>
                {t('common.search')}
              </Button>
              <Button type="button" variant="outline" onClick={resetSearch}>
                {t('common.reset')}
              </Button>
            </div>
          </div>

          <div className="overflow-hidden rounded-lg border bg-card">
            <div className="border-b px-4 py-3 text-sm font-medium">
              {t('auditAdmin.tabs.events')}
            </div>
            <div className="overflow-x-auto">
              {error ? <p className="px-4 py-3 text-sm text-destructive">{error}</p> : null}
              {loading ? (
                <p className="px-4 py-3 text-sm text-muted-foreground">
                  {t('auditAdmin.messages.loading')}
                </p>
              ) : null}
              <Table className="min-w-full text-sm">
                <TableHeader>
                  <TableRow className="border-b bg-muted/40 text-left">
                    <TableHead className="px-3 py-2">#</TableHead>
                    <TableHead className="px-3 py-2">{t('auditAdmin.columns.time')}</TableHead>
                    <TableHead className="px-3 py-2">{t('auditAdmin.columns.category')}</TableHead>
                    <TableHead className="px-3 py-2">{t('auditAdmin.columns.action')}</TableHead>
                    <TableHead className="px-3 py-2">
                      {t('auditAdmin.columns.actorUserId')}
                    </TableHead>
                    <TableHead className="px-3 py-2">
                      {t('auditAdmin.columns.targetUserId')}
                    </TableHead>
                    <TableHead className="px-3 py-2">{t('auditAdmin.columns.result')}</TableHead>
                    <TableHead className="px-3 py-2">{t('auditAdmin.columns.requestId')}</TableHead>
                    <TableHead className="px-3 py-2">{t('common.operation')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row, index) => (
                    <TableRow key={row.event_id} className="border-b align-top">
                      <TableCell className="px-3 py-2">{index + 1}</TableCell>
                      <TableCell className="px-3 py-2">{formatDateTime(row.occurred_at)}</TableCell>
                      <TableCell className="px-3 py-2">
                        {getAuditCategoryLabel(t, row.category)}
                      </TableCell>
                      <TableCell className="px-3 py-2">
                        <span title={row.action}>
                          {getAuditActionLabel(t, row.action, row.category)}
                        </span>
                      </TableCell>
                      <TableCell className="px-3 py-2">{row.actor_user_id || '-'}</TableCell>
                      <TableCell className="px-3 py-2">{row.target_user_id || '-'}</TableCell>
                      <TableCell className="px-3 py-2">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
                            row.result === 'success'
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300'
                              : 'bg-rose-100 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300'
                          }`}
                        >
                          {t(`auditAdmin.results.${row.result}`)}
                        </span>
                      </TableCell>
                      <TableCell className="px-3 py-2">{row.request_id || '-'}</TableCell>
                      <TableCell className="px-3 py-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => openDetail(row)}
                        >
                          {t('auditAdmin.actions.detail')}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span>
              {page}/{pageCount}
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setPage((current) => Math.max(1, current - 1))}
              isDisabled={page <= 1}
            >
              {t('welfareMy.pagination.prev')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setPage((current) => current + 1)}
              isDisabled={page >= pageCount}
            >
              {t('welfareMy.pagination.next')}
            </Button>
            <label className="flex items-center gap-2">
              <span>{t('welfareMy.pageSize')}</span>
              <Select
                selectedKey={String(pageSize ?? '')}
                onSelectionChange={(key) => ((value) => {
                  setPageSize(Number(value))
                  setPage(1)
                })(String(key))}
              >
                <SelectTrigger className="h-8">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[10, 20, 50].map((size) => (
                    <SelectItem key={size} id={String(size ?? '')}>
                      {size}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
          </div>
        </div>
      ) : (
        <div className="rounded-lg border bg-card p-5">
          <h2 className="text-base font-semibold">{t('auditAdmin.tabs.exports')}</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            {t('auditAdmin.export.unavailableDescription')}
          </p>
          {!canExport ? (
            <p className="mt-2 text-sm text-amber-700">
              {t('auditAdmin.export.capabilityRequiredDescription')}
            </p>
          ) : null}
        </div>
      )}

      <ShopDialog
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
      </ShopDialog>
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
