import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  createAdminSystem,
  createEntry,
  deleteAdminSystem,
  endMyEntry,
  getAdminAnalytics,
  listAdminEntries,
  listAdminSystems,
  listSystems,
  listMyEntries,
  forceEndAdminEntry,
  revalidateAdminEntry,
  searchAdminSdeSystems,
  updateAdminEntryValidation,
  updateAdminSystem,
  updateMyExpectedEndAt,
} from '@/api/generated/client'
import { unwrapContract } from '@/api/response'
import { Button } from '@/components/ui/button'
import { DataTable, type ColumnDef } from '@/components/ui/data-table'
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { confirmAction, notifyError, notifySuccess, notifyWarning } from '@/feedback'
import { useI18n } from '@/i18n'
import { formatTime } from '@/lib/format'
import { useSessionStore } from '@/stores'
import type { GalaxyRegistryEntryListParams } from '@/types/api/galaxy-registry'
import type {
  GalaxyRegistryAdminAnalytics,
  GalaxyRegistryAdminSystem,
  GalaxyRegistryEntry as GalaxyRegistryEntryItem,
  GalaxyRegistryEntryPage,
  GalaxyRegistrySdeSystem,
  GalaxyRegistrySystemItem,
  GalaxyRegistrySystems as GalaxyRegistrySystemsResponse,
} from '@/api/generated/client'

type AdminDraft = Omit<GalaxyRegistryAdminSystem, 'min_bounty_amount'> & {
  min_bounty_amount: string
  localId: string
  isNew: boolean
  dirty: boolean
}
type EntryDialog = { id: number; expectedEnd: string; actualStartAt: string | null }
type EntryFilters = Pick<
  GalaxyRegistryEntryListParams,
  'keyword' | 'status' | 'validation_status'
> & { page: number; pageSize: number }
const emptyPage: GalaxyRegistryEntryPage = { list: [], total: 0, page: 1, pageSize: 20 }
const defaultFilters: EntryFilters = {
  page: 1,
  pageSize: 20,
  keyword: '',
  status: '',
  validation_status: '',
}

function toDateInput(value: Date) {
  const offset = value.getTimezoneOffset() * 60_000
  return new Date(value.getTime() - offset).toISOString().slice(0, 16)
}

function isAllowedEnd(value: string, start: Date) {
  const end = new Date(value)
  return (
    !Number.isNaN(end.valueOf()) &&
    end > start &&
    end <= new Date(start.getTime() + 2 * 60 * 60 * 1000)
  )
}

export function DashboardGalaxyRegistryPage() {
  const { t } = useI18n()
  const roles = useSessionStore((state) => state.roles)
  const canCaptain = roles.includes('captain') || roles.includes('super_admin')
  const canAdmin = roles.includes('admin') || roles.includes('super_admin')
  const [tab, setTab] = useState('current')
  const [systems, setSystems] = useState<GalaxyRegistrySystemsResponse | null>(null)
  const [myPage, setMyPage] = useState<GalaxyRegistryEntryPage>(emptyPage)
  const [adminPage, setAdminPage] = useState<GalaxyRegistryEntryPage>(emptyPage)
  const [myFilters, setMyFilters] = useState<EntryFilters>(defaultFilters)
  const [adminFilters, setAdminFilters] = useState<EntryFilters>(defaultFilters)
  const [adminSystems, setAdminSystems] = useState<AdminDraft[]>([])
  const [sdeResults, setSdeResults] = useState<GalaxyRegistrySdeSystem[]>([])
  const [sdeKeyword, setSdeKeyword] = useState('')
  const [analytics, setAnalytics] = useState<GalaxyRegistryAdminAnalytics | null>(null)
  const [analyticsRange, setAnalyticsRange] = useState({ start: '', end: '' })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [entryDialog, setEntryDialog] = useState<EntryDialog | null>(null)
  const [validationDialog, setValidationDialog] = useState<GalaxyRegistryEntryItem | null>(null)
  const [validation, setValidation] = useState<'valid' | 'violation'>('valid')
  const [violationReason, setViolationReason] = useState('')

  const loadSystems = useCallback(async () => {
    setSystems(await unwrapContract(listSystems(), ''))
  }, [])
  const loadCaptain = useCallback(async () => {
    setMyPage(
      await unwrapContract(
        listMyEntries({
          current: myFilters.page,
          size: myFilters.pageSize,
          status: myFilters.status || undefined,
          validation_status: myFilters.validation_status || undefined,
        }),
        ''
      )
    )
  }, [myFilters])
  const loadAdmin = useCallback(async () => {
    const [entries, configured, nextAnalytics] = await Promise.all([
      unwrapContract(
        listAdminEntries({
          current: adminFilters.page,
          size: adminFilters.pageSize,
          keyword: adminFilters.keyword || undefined,
          status: adminFilters.status || undefined,
          validation_status: adminFilters.validation_status || undefined,
        }),
        ''
      ),
      unwrapContract(listAdminSystems(), ''),
      unwrapContract(
        getAdminAnalytics({
          start_date: analyticsRange.start || undefined,
          end_date: analyticsRange.end || undefined,
        }),
        ''
      ),
    ])
    setAdminPage(entries)
    setAdminSystems((current) =>
      current.some((row) => row.dirty)
        ? current
        : configured.map((row) => ({
            ...row,
            min_bounty_amount: String(row.min_bounty_amount),
            localId: String(row.id),
            isNew: false,
            dirty: false,
          }))
    )
    setAnalytics(nextAnalytics)
  }, [adminFilters, analyticsRange])
  const loadActiveTab = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      if (tab === 'current') await loadSystems()
      if (tab === 'captain' && canCaptain) await loadCaptain()
      if (tab === 'admin' && canAdmin) await loadAdmin()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('common.fetchFail'))
    } finally {
      setLoading(false)
    }
  }, [canAdmin, canCaptain, loadAdmin, loadCaptain, loadSystems, t, tab])
  useEffect(() => {
    const timer = window.setTimeout(() => void loadActiveTab(), 0)
    return () => window.clearTimeout(timer)
  }, [loadActiveTab])

  const act = useCallback(
    async (action: () => Promise<unknown>, refresh: 'tab' | 'all' = 'tab') => {
      try {
        await action()
        notifySuccess(t('galaxyRegistry.actionSuccess'))
        if (refresh === 'all') {
          await Promise.all([
            loadSystems(),
            canAdmin ? loadAdmin() : Promise.resolve(),
            canCaptain ? loadCaptain() : Promise.resolve(),
          ])
        } else await loadActiveTab()
      } catch (cause) {
        notifyError(cause instanceof Error ? cause.message : t('galaxyRegistry.actionFailed'))
      }
    },
    [canAdmin, canCaptain, loadActiveTab, loadAdmin, loadCaptain, loadSystems, t]
  )

  const updateDraft = (localId: string, changes: Partial<AdminDraft>) =>
    setAdminSystems((rows) =>
      rows.map((row) => (row.localId === localId ? { ...row, ...changes, dirty: true } : row))
    )
  const addSde = (item: GalaxyRegistrySdeSystem) =>
    setAdminSystems((rows) =>
      rows.some((row) => row.solar_system_id === item.solar_system_id)
        ? rows
        : [
            ...rows,
            {
              ...item,
              id: 0,
              note: '',
              min_bounty_amount: '0',
              is_enabled: true,
              created_at: '',
              updated_at: '',
              localId: `new-${item.solar_system_id}`,
              isNew: true,
              dirty: true,
            },
          ]
    )
  const removeDraft = useCallback(
    async (row: AdminDraft) => {
      if (row.isNew) {
        setAdminSystems((rows) => rows.filter((item) => item.localId !== row.localId))
        return
      }
      if (
        !(await confirmAction({
          title: t('common.delete'),
          message: t('galaxyRegistry.deleteSystem', { name: row.solar_system_name }),
          confirmText: t('common.delete'),
          cancelText: t('common.cancel'),
        }))
      )
        return
      await act(async () => {
        await unwrapContract(deleteAdminSystem(row.id), '')
        setAdminSystems((rows) => rows.filter((item) => item.localId !== row.localId))
      }, 'all')
    },
    [act, t]
  )
  const saveDrafts = async () =>
    act(async () => {
      const invalid = adminSystems.find(
        (row) =>
          row.min_bounty_amount === '' ||
          !Number.isFinite(Number(row.min_bounty_amount)) ||
          Number(row.min_bounty_amount) < 0
      )
      if (invalid)
        throw new Error(t('galaxyRegistry.invalidBounty', { name: invalid.solar_system_name }))
      for (const row of adminSystems) {
        if (row.isNew)
          await unwrapContract(
            createAdminSystem({
              solar_system_id: row.solar_system_id,
              note: row.note,
              min_bounty_amount: Number(row.min_bounty_amount),
              is_enabled: row.is_enabled,
            }),
            ''
          )
        else if (row.dirty)
          await unwrapContract(
            updateAdminSystem(row.id, {
              note: row.note,
              min_bounty_amount: Number(row.min_bounty_amount),
              is_enabled: row.is_enabled,
            }),
            ''
          )
      }
      setAdminSystems([])
    }, 'all')
  const submitExpectedEnd = async () => {
    if (
      !entryDialog ||
      !isAllowedEnd(
        entryDialog.expectedEnd,
        entryDialog.actualStartAt ? new Date(entryDialog.actualStartAt) : new Date()
      )
    ) {
      notifyWarning(t('galaxyRegistry.actionFailed'))
      return
    }
    await act(async () => {
      if (entryDialog.id < 0)
        await unwrapContract(
          createEntry({
            system_config_id: -entryDialog.id,
            expected_end_at: new Date(entryDialog.expectedEnd).toISOString(),
          }),
          ''
        )
      else
        await unwrapContract(
          updateMyExpectedEndAt(entryDialog.id, {
            expected_end_at: new Date(entryDialog.expectedEnd).toISOString(),
          }),
          ''
        )
      setEntryDialog(null)
    }, 'all')
  }

  const systemColumns = useMemo<ColumnDef<GalaxyRegistrySystemItem, unknown>[]>(
    () => [
      { accessorKey: 'solar_system_name', header: t('galaxyRegistry.system') },
      { accessorKey: 'region_name', header: t('galaxyRegistry.region') },
      { accessorKey: 'status', header: t('common.status') },
      { accessorKey: 'note', header: t('galaxyRegistry.fields.note') },
      {
        id: 'captain',
        header: t('galaxyRegistry.captain'),
        cell: ({ row }) => row.original.active_entry?.captain_character_name ?? '-',
      },
      {
        id: 'end',
        header: t('galaxyRegistry.expectedEnd'),
        cell: ({ row }) => formatTime(row.original.active_entry?.expected_end_at),
      },
      {
        id: 'actions',
        header: t('common.operation'),
        cell: ({ row }) => {
          const entry = row.original.active_entry
          if (!canCaptain) return null
          if (entry?.is_mine)
            return (
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setEntryDialog({
                      id: entry.entry_id,
                      expectedEnd: toDateInput(new Date(entry.expected_end_at)),
                      actualStartAt: entry.actual_start_at,
                    })
                  }
                >
                  {t('common.edit')}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    void act(() => unwrapContract(endMyEntry(entry.entry_id), ''), 'all')
                  }
                >
                  {t('galaxyRegistry.end')}
                </Button>
              </div>
            )
          return row.original.status === 'idle' || row.original.status === 'overdue' ? (
            <Button
              size="sm"
              onClick={() =>
                setEntryDialog({
                  id: -row.original.system_config_id,
                  expectedEnd: toDateInput(new Date(Date.now() + 60 * 60 * 1000)),
                  actualStartAt: null,
                })
              }
            >
              {t('galaxyRegistry.register')}
            </Button>
          ) : null
        },
      },
    ],
    [act, canCaptain, t]
  )
  const entryColumns = useMemo<ColumnDef<GalaxyRegistryEntryItem, unknown>[]>(
    () => [
      { accessorKey: 'solar_system_name', header: t('galaxyRegistry.system') },
      { accessorKey: 'captain_character_name', header: t('galaxyRegistry.captain') },
      { accessorKey: 'status', header: t('common.status') },
      { accessorKey: 'validation_status', header: t('galaxyRegistry.validation') },
      {
        id: 'started',
        header: t('galaxyRegistry.startedAt'),
        cell: ({ row }) => formatTime(row.original.actual_start_at),
      },
      {
        id: 'actions',
        header: t('common.operation'),
        cell: ({ row }) =>
          tab === 'captain' && row.original.status === 'active' ? (
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  setEntryDialog({
                    id: row.original.id,
                    expectedEnd: toDateInput(new Date(row.original.expected_end_at)),
                    actualStartAt: row.original.actual_start_at,
                  })
                }
              >
                {t('common.edit')}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  void act(() => unwrapContract(endMyEntry(row.original.id), ''), 'all')
                }
              >
                {t('galaxyRegistry.end')}
              </Button>
            </div>
          ) : tab === 'admin' ? (
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  void act(() => unwrapContract(revalidateAdminEntry(row.original.id), ''), 'all')
                }
              >
                {t('galaxyRegistry.revalidate')}
              </Button>
              {row.original.status === 'active' && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    void act(() => unwrapContract(forceEndAdminEntry(row.original.id), ''), 'all')
                  }
                >
                  {t('galaxyRegistry.forceEnd')}
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setValidationDialog(row.original)
                  setValidation(
                    row.original.validation_status === 'violation' ? 'violation' : 'valid'
                  )
                  setViolationReason(row.original.violation_reason ?? '')
                }}
              >
                {t('common.edit')}
              </Button>
            </div>
          ) : null,
      },
    ],
    [act, t, tab]
  )
  const adminSystemColumns = useMemo<ColumnDef<AdminDraft, unknown>[]>(
    () => [
      { accessorKey: 'solar_system_name', header: t('galaxyRegistry.system') },
      { accessorKey: 'region_name', header: t('galaxyRegistry.region') },
      {
        id: 'note',
        header: t('galaxyRegistry.fields.note'),
        cell: ({ row }) => (
          <Input
            value={row.original.note}
            onChange={(event) => updateDraft(row.original.localId, { note: event.target.value })}
          />
        ),
      },
      {
        id: 'bounty',
        header: t('galaxyRegistry.fields.minBounty'),
        cell: ({ row }) => (
          <Input
            type="number"
            min="0"
            step="any"
            required
            aria-label={`${t('galaxyRegistry.fields.minBounty')} · ${row.original.solar_system_name}`}
            value={row.original.min_bounty_amount}
            onChange={(event) =>
              updateDraft(row.original.localId, {
                min_bounty_amount: event.target.value,
              })
            }
          />
        ),
      },
      {
        id: 'enabled',
        header: t('galaxyRegistry.fields.enabled'),
        cell: ({ row }) => (
          <Switch
            isSelected={row.original.is_enabled}
            onChange={(value) => updateDraft(row.original.localId, { is_enabled: value })}
          />
        ),
      },
      {
        id: 'dirty',
        header: t('common.status'),
        cell: ({ row }) =>
          row.original.isNew
            ? t('galaxyRegistry.statuses.pending')
            : row.original.dirty
              ? t('common.edit')
              : '-',
      },
      {
        id: 'actions',
        header: t('common.operation'),
        cell: ({ row }) => (
          <Button size="sm" variant="outline" onClick={() => void removeDraft(row.original)}>
            {t('common.delete')}
          </Button>
        ),
      },
    ],
    [removeDraft, t]
  )
  const tableProps = {
    loading,
    error,
    onRetry: () => void loadActiveTab(),
    loadingText: t('common.loading'),
    emptyText: t('common.empty'),
  }
  const pagination = (
    filters: EntryFilters,
    page: GalaxyRegistryEntryPage,
    setFilters: (updater: (current: EntryFilters) => EntryFilters) => void
  ) => ({
    page: filters.page,
    pageSize: filters.pageSize,
    total: page.total,
    onPageChange: (next: number) => setFilters((current) => ({ ...current, page: next })),
    onPageSizeChange: (pageSize: number) =>
      setFilters((current) => ({ ...current, page: 1, pageSize })),
    previousLabel: t('common.previous'),
    nextLabel: t('common.next'),
    pageSizeLabel: t('common.pageSize'),
  })
  const filters = (
    value: EntryFilters,
    setValue: (updater: (current: EntryFilters) => EntryFilters) => void,
    keyword = false
  ) => (
    <div className="flex flex-wrap gap-2">
      {keyword && (
        <Input
          placeholder={t('galaxyRegistry.fields.keyword')}
          value={value.keyword ?? ''}
          onChange={(event) =>
            setValue((current) => ({ ...current, page: 1, keyword: event.target.value }))
          }
        />
      )}
      <Select
        selectedKey={String(value.status ?? '')}
        onSelectionChange={(key) =>
          ((value) =>
            setValue((current) => ({
              ...current,
              page: 1,
              status: value as EntryFilters['status'],
            })))(String(key))
        }
      >
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem id="">{t('common.all')}</SelectItem>
          <SelectItem id="active">{t('galaxyRegistry.statuses.active')}</SelectItem>
          <SelectItem id="completed">{t('galaxyRegistry.statuses.completed')}</SelectItem>
        </SelectContent>
      </Select>
      <Select
        selectedKey={String(value.validation_status ?? '')}
        onSelectionChange={(key) =>
          ((value) =>
            setValue((current) => ({
              ...current,
              page: 1,
              validation_status: value as EntryFilters['validation_status'],
            })))(String(key))
        }
      >
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem id="">{t('common.all')}</SelectItem>
          <SelectItem id="pending">{t('galaxyRegistry.statuses.pending')}</SelectItem>
          <SelectItem id="valid">{t('galaxyRegistry.statuses.valid')}</SelectItem>
          <SelectItem id="violation">{t('galaxyRegistry.statuses.violation')}</SelectItem>
        </SelectContent>
      </Select>
      <Button variant="outline" onClick={() => void loadActiveTab()}>
        {t('common.search')}
      </Button>
    </div>
  )

  const endTime = entryDialog?.expectedEnd ? new Date(entryDialog.expectedEnd) : null
  const offset = new Intl.DateTimeFormat('en-US', { timeZoneName: 'longOffset' })
    .formatToParts(endTime ?? new Date())
    .find((part) => part.type === 'timeZoneName')
    ?.value.replace('GMT', 'UTC')
  return (
    <section className="space-y-5">
      <header>
        <h1 className="text-xl font-semibold">{t('galaxyRegistry.title')}</h1>
        <p className="text-sm text-muted-foreground">{t('galaxyRegistry.subtitle')}</p>
      </header>
      <span className="sr-only">{t('galaxyRegistry.adminEntries')}</span>
      <Tabs selectedKey={tab} onSelectionChange={(key) => setTab(String(key))}>
        <TabsList>
          <TabsTrigger id="current">{t('galaxyRegistry.tabs.current')}</TabsTrigger>
          {canCaptain && <TabsTrigger id="captain">{t('galaxyRegistry.tabs.captain')}</TabsTrigger>}
          {canAdmin && <TabsTrigger id="admin">{t('galaxyRegistry.tabs.admin')}</TabsTrigger>}
        </TabsList>
        <TabsContent id="current" className="space-y-4">
          {systems && (
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded border p-3">
                {t('galaxyRegistry.idle')}: {systems.summary.idle_count}
              </div>
              <div className="rounded border p-3">
                {t('galaxyRegistry.busy')}: {systems.summary.busy_count}
              </div>
              <div className="rounded border p-3">
                {t('galaxyRegistry.overdue')}: {systems.summary.overdue_count}
              </div>
            </div>
          )}
          <DataTable
            columns={systemColumns}
            data={systems?.items ?? []}
            ariaLabel={t('galaxyRegistry.tabs.current')}
            getRowId={(row) => String(row.system_config_id)}
            {...tableProps}
          />
        </TabsContent>
        <TabsContent id="captain" className="space-y-4">
          {filters(myFilters, setMyFilters)}
          <DataTable
            columns={entryColumns}
            data={myPage.list}
            ariaLabel={t('galaxyRegistry.tabs.captain')}
            onClearFilters={
              myFilters.status || myFilters.validation_status || myFilters.keyword
                ? () => setMyFilters(defaultFilters)
                : undefined
            }
            getRowId={(row) => String(row.id)}
            {...tableProps}
            pagination={pagination(myFilters, myPage, setMyFilters)}
          />
        </TabsContent>
        <TabsContent id="admin" className="space-y-5">
          <div className="flex flex-wrap gap-2">
            <Input
              placeholder={t('galaxyRegistry.fields.keyword')}
              value={sdeKeyword}
              onChange={(event) => setSdeKeyword(event.target.value)}
            />
            <Button
              onClick={() =>
                void act(
                  async () =>
                    setSdeResults(
                      await unwrapContract(
                        searchAdminSdeSystems({ keyword: sdeKeyword || undefined, limit: 20 }),
                        ''
                      )
                    ),
                  'tab'
                )
              }
            >
              {t('common.search')}
            </Button>
            <Button
              variant="outline"
              isDisabled={!adminSystems.some((row) => row.dirty)}
              onClick={() => void saveDrafts()}
            >
              {t('common.save')}
            </Button>
          </div>
          {sdeResults.map((item) => (
            <div
              key={item.solar_system_id}
              className="flex items-center justify-between rounded border p-2"
            >
              <span>{item.solar_system_name}</span>
              <Button
                size="sm"
                isDisabled={adminSystems.some(
                  (row) => row.solar_system_id === item.solar_system_id
                )}
                onClick={() => addSde(item)}
              >
                {t('galaxyRegistry.register')}
              </Button>
            </div>
          ))}
          <DataTable
            columns={adminSystemColumns}
            data={adminSystems}
            ariaLabel={t('galaxyRegistry.tabs.admin')}
            getRowId={(row) => row.localId}
            {...tableProps}
          />
          {analytics && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2">
                <Input
                  type="date"
                  value={analyticsRange.start}
                  onChange={(event) =>
                    setAnalyticsRange((range) => ({ ...range, start: event.target.value }))
                  }
                />
                <Input
                  type="date"
                  value={analyticsRange.end}
                  onChange={(event) =>
                    setAnalyticsRange((range) => ({ ...range, end: event.target.value }))
                  }
                />
                <Button variant="outline" onClick={() => void loadActiveTab()}>
                  {t('common.search')}
                </Button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded border p-3">
                  {t('galaxyRegistry.analytics.recent7d')}: {analytics.recent_7d.valid_count} /{' '}
                  {analytics.recent_7d.entry_count}
                </div>
                <div className="rounded border p-3">
                  {t('galaxyRegistry.analytics.recent30d')}: {analytics.recent_30d.valid_count} /{' '}
                  {analytics.recent_30d.entry_count}
                </div>
              </div>
            </div>
          )}
          {filters(adminFilters, setAdminFilters, true)}
          <DataTable
            columns={entryColumns}
            data={adminPage.list}
            ariaLabel={t('galaxyRegistry.adminEntries')}
            onClearFilters={
              adminFilters.status || adminFilters.validation_status || adminFilters.keyword
                ? () => setAdminFilters(defaultFilters)
                : undefined
            }
            getRowId={(row) => String(row.id)}
            {...tableProps}
            pagination={pagination(adminFilters, adminPage, setAdminFilters)}
          />
        </TabsContent>
      </Tabs>
      <Dialog isOpen={entryDialog !== null} onOpenChange={(open) => !open && setEntryDialog(null)}>
        <div>
          <DialogHeader>
            <DialogTitle>{t('galaxyRegistry.expectedEnd')}</DialogTitle>
          </DialogHeader>
          <label htmlFor="galaxy-expected-end">
            {t('galaxyRegistry.expectedEnd')} · {t('common.localTime')} (
            {offset === 'UTC' ? 'UTC+00:00' : offset})
          </label>
          <Input
            id="galaxy-expected-end"
            aria-describedby="galaxy-utc"
            type="datetime-local"
            value={entryDialog?.expectedEnd ?? ''}
            onChange={(event) =>
              setEntryDialog((value) =>
                value ? { ...value, expectedEnd: event.target.value } : null
              )
            }
          />
          <p id="galaxy-utc" className="text-sm text-muted-foreground">
            {endTime &&
              `${t('common.eveTime')}: ${endTime.toISOString().slice(0, 16).replace('T', ' ')}`}
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEntryDialog(null)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={() => void submitExpectedEnd()}>{t('common.save')}</Button>
          </DialogFooter>
        </div>
      </Dialog>
      <Dialog
        isOpen={validationDialog !== null}
        onOpenChange={(open) => !open && setValidationDialog(null)}
      >
        <div>
          <DialogHeader>
            <DialogTitle>{t('galaxyRegistry.validation')}</DialogTitle>
          </DialogHeader>
          <Select
            selectedKey={String(validation ?? '')}
            onSelectionChange={(key) =>
              ((value) => setValidation(value as 'valid' | 'violation'))(String(key))
            }
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem id="valid">{t('galaxyRegistry.statuses.valid')}</SelectItem>
              <SelectItem id="violation">{t('galaxyRegistry.statuses.violation')}</SelectItem>
            </SelectContent>
          </Select>
          {validation === 'violation' && (
            <Input
              placeholder={t('galaxyRegistry.fields.violationReason')}
              value={violationReason}
              onChange={(event) => setViolationReason(event.target.value)}
            />
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setValidationDialog(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              onClick={() =>
                void act(async () => {
                  if (validationDialog)
                    await unwrapContract(
                      updateAdminEntryValidation(validationDialog.id, {
                        validation_status: validation,
                        violation_reason:
                          validation === 'violation' ? violationReason || undefined : undefined,
                      }),
                      ''
                    )
                  setValidationDialog(null)
                }, 'all')
              }
            >
              {t('common.save')}
            </Button>
          </DialogFooter>
        </div>
      </Dialog>
    </section>
  )
}
