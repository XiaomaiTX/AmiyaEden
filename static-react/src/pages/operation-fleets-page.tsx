import { confirmAction } from '@/feedback/service'
import { Badge } from '@/components/ui/badge'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { listMyEveCharacters } from '@/api/generated/client'
import { listFleets, syncESIMembers, type FleetListItem } from '@/api/generated/client'
import {
  createFleet,
  deleteFleet,
  refreshFleetESI,
  issuePap,
  updateFleet,
  listFleetConfigs,
} from '@/api/generated/client'
import { unwrapContract } from '@/api/response'
import { Button } from '@/components/ui/button'
import { DataTable, type ColumnDef } from '@/components/ui/data-table'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { Checkbox } from '@/components/ui/checkbox'
import { useI18n } from '@/i18n'
import {
  fleetQQPingErrorKey,
  isFleetCreationUnconfirmed,
  isFleetQQAdmissionError,
} from '@/lib/fleet-qq-ping'
import { useSessionStore } from '@/stores'
import type { EveCharacter } from '@/types/api/auth'
import type {
  FleetRecordAutoSrpMode as FleetAutoSrpMode,
  FleetCreateInputImportance as FleetImportance,
} from '@/api/generated/client'
import type { FleetConfigRecord as FleetConfigItem } from '@/api/generated/client'
import { FormDialog } from '@/components/ui/form-dialog'
import { formatDateTime, getErrorMessage } from './shop-page-utils'

type FleetFormState = {
  title: string
  description: string
  importance: string
  pap_count: number
  character_id: number | ''
  start_at: string
  end_at: string
  fleet_config_id: number | ''
  send_ping: boolean
  send_qq_ping: boolean
  auto_srp_mode: FleetAutoSrpMode
}

const defaultFormState: FleetFormState = {
  title: '',
  description: '',
  importance: 'other',
  pap_count: 1,
  character_id: '',
  start_at: '',
  end_at: '',
  fleet_config_id: '',
  send_ping: true,
  send_qq_ping: false,
  auto_srp_mode: 'disabled',
}

function toLocalInputValue(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function toIsoFromLocalInput(value: string) {
  if (!value) return ''
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toISOString()
}

function createImportance(value: string): FleetImportance {
  return value === 'cta' || value === 'strat_op' ? value : 'other'
}

function importanceBadgeVariant(value: string) {
  switch (value) {
    case 'cta':
      return 'warning'
    case 'strat_op':
      return 'success'
    default:
      return 'muted'
  }
}

export function OperationFleetsPage() {
  const { t } = useI18n()
  const navigate = useNavigate()
  const roles = useSessionStore((state) => state.roles)
  const [listError, setListError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [fleets, setFleets] = useState<FleetListItem[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [importance, setImportance] = useState('')
  const [refreshSeed, setRefreshSeed] = useState(0)
  const [characters, setCharacters] = useState<EveCharacter[]>([])
  const [configPage, setConfigPage] = useState(0)
  const [configTotal, setConfigTotal] = useState(0)
  const [configsFailed, setConfigsFailed] = useState(false)
  const [configsLoading, setConfigsLoading] = useState(true)
  const [charactersFailed, setCharactersFailed] = useState(false)
  const [fleetConfigs, setFleetConfigs] = useState<FleetConfigItem[]>([])
  const [dialogOpen, setDialogOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const submitPending = useRef(false)
  const [submitError, setSubmitError] = useState('')
  const [queuedCount, setQueuedCount] = useState<number | null>(null)
  const [editingFleet, setEditingFleet] = useState<FleetListItem | null>(null)
  const [papFleetId, setPapFleetId] = useState<string | null>(null)
  const [form, setForm] = useState<FleetFormState>(defaultFormState)
  const [autoSrpModeTouched, setAutoSrpModeTouched] = useState(false)

  const canManageFleet = roles.some((role) =>
    ['super_admin', 'admin', 'fc', 'senior_fc'].includes(role)
  )
  const canDeleteFleet = roles.some((role) => ['super_admin', 'admin'].includes(role))

  const loadData = useCallback(async () => {
    setListError(null)
    setLoading(true)
    setError(null)
    try {
      const response = await unwrapContract(
        listFleets({
          current: page,
          size: pageSize,
          importance: importance || undefined,
        }),
        'fetch fleet list failed'
      ).then((data) => data ?? { list: [], total: 0, page: 1, pageSize: 20 })
      setFleets(response.list ?? [])
      setTotal(response.total ?? 0)
      setPage(response.page ?? page)
      setPageSize(response.pageSize ?? pageSize)
    } catch (caughtError) {
      setListError(getErrorMessage(caughtError, t('fleet.manage.loadFailed')))
      setFleets([])
      setTotal(0)
    } finally {
      setLoading(false)
    }
  }, [importance, page, pageSize, t])

  const loadCharacters = useCallback(async () => {
    setCharactersFailed(false)
    try {
      setCharacters(
        await unwrapContract(listMyEveCharacters(), 'fetch characters failed').then(
          (data) => data ?? []
        )
      )
    } catch {
      setCharactersFailed(true)
      setCharacters([])
    }
  }, [])

  const loadFleetConfigs = useCallback(async (current = 1) => {
    setConfigsLoading(true)
    setConfigsFailed(false)
    try {
      const response = await unwrapContract(
        listFleetConfigs({ current, size: 100 }),
        'fetch fleet config list failed'
      )
      const items = response.list ?? []
      setFleetConfigs((previous) => (current === 1 ? items : [...previous, ...items]))
      setConfigPage(current)
      setConfigTotal(items.length ? (response.total ?? 0) : 0)
    } catch {
      setConfigsFailed(true)
    } finally {
      setConfigsLoading(false)
    }
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadData()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [loadData, refreshSeed])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadCharacters()
      void loadFleetConfigs()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [loadCharacters, loadFleetConfigs])

  const openCreateDialog = useCallback(() => {
    setEditingFleet(null)
    setForm(defaultFormState)
    setAutoSrpModeTouched(false)
    setSubmitError('')
    setQueuedCount(null)
    setDialogOpen(true)
  }, [])

  const openEditDialog = useCallback((fleet: FleetListItem) => {
    setEditingFleet(fleet)
    setSubmitError('')
    setQueuedCount(null)
    setForm({
      title: fleet.title,
      description: fleet.description ?? '',
      importance: fleet.importance,
      pap_count: fleet.pap_count,
      character_id: fleet.fc_character_id,
      start_at: toLocalInputValue(fleet.start_at),
      end_at: toLocalInputValue(fleet.end_at),
      fleet_config_id: fleet.fleet_config_id ?? '',
      send_ping: true,
      send_qq_ping: false,
      auto_srp_mode: fleet.auto_srp_mode,
    })
    setAutoSrpModeTouched(false)
    setDialogOpen(true)
  }, [])

  const submit = useCallback(async () => {
    if (submitPending.current) return
    if (!form.title.trim()) {
      setSubmitError(t('fleet.manage.requiredTitle'))
      return
    }
    if (!form.character_id) {
      setSubmitError(t('fleet.manage.requiredFc'))
      return
    }
    if (!form.start_at || !form.end_at) {
      setSubmitError(t('fleet.manage.requiredTimeRange'))
      return
    }

    submitPending.current = true
    setSaving(true)
    setSubmitError('')
    const sendQQ = !editingFleet && form.send_qq_ping
    try {
      const payload = {
        title: form.title.trim(),
        description: form.description.trim() || undefined,
        importance: form.importance,
        pap_count: form.pap_count,
        character_id: Number(form.character_id),
        start_at: toIsoFromLocalInput(form.start_at),
        end_at: toIsoFromLocalInput(form.end_at),
        fleet_config_id: form.fleet_config_id ? Number(form.fleet_config_id) : null,
        auto_srp_mode: form.auto_srp_mode,
      }

      if (editingFleet) {
        await unwrapContract(updateFleet(editingFleet.id, payload), 'update fleet failed')
      } else {
        const created = await unwrapContract(
          createFleet({
            ...payload,
            importance: createImportance(form.importance),
            send_ping: form.send_ping,
            send_qq_ping: sendQQ,
          }),
          t('fleet.manage.saveFailed')
        )
        if (created.qq_notification?.status === 'queued') {
          setQueuedCount(created.qq_notification.task_count)
        }
      }

      setDialogOpen(false)
      setEditingFleet(null)
      setRefreshSeed((current) => current + 1)
    } catch (caughtError) {
      if (sendQQ && isFleetQQAdmissionError(caughtError)) {
        setSubmitError(
          t('fleet.qqPing.createRejected', { reason: t(fleetQQPingErrorKey(caughtError)) })
        )
      } else if (sendQQ && isFleetCreationUnconfirmed(caughtError)) {
        setSubmitError(t('fleet.qqPing.createUnconfirmed'))
      } else {
        setSubmitError(getErrorMessage(caughtError, t('fleet.manage.saveFailed')))
      }
    } finally {
      submitPending.current = false
      setSaving(false)
    }
  }, [editingFleet, form, t])

  const handleDelete = useCallback(
    async (fleet: FleetListItem) => {
      if (
        !(await confirmAction({
          title: t('adminActions.deleteFleet'),
          message: t('fleet.manage.deleteConfirm', { title: fleet.title }),
          confirmText: t('adminActions.deleteFleet'),
          cancelText: t('common.cancel'),
        }))
      ) {
        return
      }

      try {
        await unwrapContract(deleteFleet(fleet.id), 'delete fleet failed')
        setRefreshSeed((current) => current + 1)
      } catch (caughtError) {
        setError(getErrorMessage(caughtError, t('fleet.manage.deleteFailed')))
      }
    },
    [t]
  )

  const handleIssuePap = useCallback(
    async (fleet: FleetListItem) => {
      if (
        !(await confirmAction({
          title: t('adminActions.issuePap'),
          message: t('fleet.manage.issuePapConfirm', {
            title: fleet.title,
          }),
          confirmText: t('adminActions.issuePap'),
          cancelText: t('common.cancel'),
        }))
      ) {
        return
      }

      setPapFleetId(fleet.id)
      try {
        if (!fleet.esi_fleet_id) {
          await unwrapContract(refreshFleetESI(fleet.id), 'refresh fleet esi failed')
        }
        await unwrapContract(syncESIMembers(fleet.id), 'sync fleet members failed')
        await unwrapContract(issuePap(fleet.id), 'issue pap failed')
        setRefreshSeed((current) => current + 1)
      } catch (caughtError) {
        setError(getErrorMessage(caughtError, t('fleet.manage.issuePapFailed')))
      } finally {
        setPapFleetId(null)
      }
    },
    [t]
  )

  const importanceLabel = useCallback(
    (value: string) => {
      const key = `fleet.importance.${value}`
      const translated = t(key)
      return translated === key ? value : translated
    },
    [t]
  )

  const columns = useMemo<ColumnDef<FleetListItem>[]>(
    () => [
      {
        accessorKey: 'title',
        header: t('fleet.fields.title'),
        cell: ({ row }) => (
          <>
            <Button
              type="button"
              variant="link"
              className="h-auto p-0 font-medium"
              onClick={() => navigate(`/operation/fleet-detail/${row.original.id}`)}
            >
              {row.original.title}
            </Button>
            <div className="line-clamp-2 text-xs text-muted-foreground">
              {row.original.description || '-'}
            </div>
          </>
        ),
      },
      {
        accessorKey: 'importance',
        header: t('fleet.fields.importance'),
        cell: ({ row }) => (
          <Badge variant={importanceBadgeVariant(row.original.importance)}>
            {importanceLabel(row.original.importance)}
          </Badge>
        ),
      },
      {
        id: 'fc',
        header: t('fleet.fields.fc'),
        cell: ({ row }) => (
          <>
            <div>{row.original.fc_display_name || row.original.fc_character_name}</div>
            <div className="text-xs text-muted-foreground">#{row.original.fc_character_id}</div>
          </>
        ),
      },
      {
        id: 'timeRange',
        header: t('fleet.fields.timeRange'),
        cell: ({ row }) => (
          <span className="text-xs text-muted-foreground">
            {formatDateTime(row.original.start_at)} <span className="mx-1">~</span>{' '}
            {formatDateTime(row.original.end_at)}
          </span>
        ),
      },
      { accessorKey: 'pap_count', header: t('fleet.fields.papCount') },
      {
        accessorKey: 'updated_at',
        header: t('common.updatedAt'),
        cell: ({ row }) => formatDateTime(row.original.updated_at),
      },
      {
        id: 'actions',
        header: t('common.operation'),
        cell: ({ row }) => (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => navigate(`/operation/fleet-detail/${row.original.id}`)}
            >
              {t('fleet.manage.detail')}
            </Button>
            {canManageFleet ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => openEditDialog(row.original)}
              >
                {t('common.edit')}
              </Button>
            ) : null}
            {canManageFleet ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void handleIssuePap(row.original)}
                isDisabled={papFleetId === row.original.id}
              >
                {t('fleet.pap.issue')}
              </Button>
            ) : null}
            {canDeleteFleet ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void handleDelete(row.original)}
              >
                {t('common.delete')}
              </Button>
            ) : null}
          </div>
        ),
      },
    ],
    [
      canDeleteFleet,
      canManageFleet,
      handleDelete,
      handleIssuePap,
      importanceLabel,
      navigate,
      openEditDialog,
      papFleetId,
      t,
    ]
  )

  return (
    <section className="space-y-4">
      <div className="rounded-lg border bg-card p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h1 className="text-xl font-semibold">{t('fleet.manage.title')}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{t('fleet.manage.subtitle')}</p>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <label className="space-y-1">
              <span className="text-sm text-muted-foreground">{t('fleet.fields.importance')}</span>
              <Select
                aria-label={t('fleet.fields.importance')}
                selectedKey={String(importance ?? '')}
                onSelectionChange={(key) =>
                  ((value) => {
                    setImportance(value)
                    setPage(1)
                  })(String(key))
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem id="">{t('fleet.manage.allImportance')}</SelectItem>
                  <SelectItem id="strat_op">{importanceLabel('strat_op')}</SelectItem>
                  <SelectItem id="cta">{importanceLabel('cta')}</SelectItem>
                  <SelectItem id="other">{importanceLabel('other')}</SelectItem>
                </SelectContent>
              </Select>
            </label>
            <Button
              type="button"
              variant="outline"
              onClick={() => setRefreshSeed((current) => current + 1)}
            >
              {t('common.refresh')}
            </Button>
            <Button type="button" onClick={openCreateDialog} isDisabled={!canManageFleet}>
              {t('fleet.manage.create')}
            </Button>
          </div>
        </div>
      </div>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {queuedCount !== null ? (
        <p className="text-sm text-muted-foreground" role="status">
          {t('fleet.qqPing.createdQueued', { count: queuedCount })}
        </p>
      ) : null}

      <DataTable
        ariaLabel={t('fleet.manage.title')}
        onRetry={loadData}
        onClearFilters={
          importance
            ? () => {
                setImportance('')
                setPage(1)
              }
            : undefined
        }
        columns={columns}
        data={fleets}
        getRowId={(fleet) => String(fleet.id)}
        loading={loading}
        error={listError}
        loadingText={t('fleet.manage.loading')}
        emptyText={t('fleet.manage.empty')}
        pagination={{
          page,
          pageSize,
          total,
          onPageChange: setPage,
          onPageSizeChange: (nextPageSize) => {
            setPageSize(nextPageSize)
            setPage(1)
          },
          pageSizeOptions: [10, 20, 50],
          previousLabel: t('welfareMy.pagination.prev'),
          nextLabel: t('welfareMy.pagination.next'),
          pageSizeLabel: t('welfareMy.pageSize'),
        }}
      />

      <FormDialog
        open={dialogOpen}
        title={editingFleet ? t('fleet.manage.edit') : t('fleet.manage.create')}
        onClose={() => {
          if (submitPending.current) return
          setDialogOpen(false)
          setEditingFleet(null)
          setForm(defaultFormState)
        }}
        closeLabel={t('common.close')}
        widthClass="w-full sm:max-w-3xl"
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setDialogOpen(false)
                setEditingFleet(null)
                setForm(defaultFormState)
              }}
              isDisabled={saving}
            >
              {t('common.cancel')}
            </Button>
            <Button type="button" onClick={() => void submit()} isDisabled={saving}>
              {saving ? t('fleet.manage.saving') : t('common.confirm')}
            </Button>
          </>
        }
      >
        {submitError ? (
          <p className="mb-4 text-sm text-destructive" role="alert">
            {submitError}
          </p>
        ) : null}
        <fieldset disabled={saving} className="grid gap-4 md:grid-cols-2">
          <label className="space-y-2 md:col-span-2">
            <span className="text-sm text-muted-foreground">{t('fleet.fields.title')}</span>
            <Input
              value={form.title}
              onChange={(event) =>
                setForm((current) => ({ ...current, title: event.target.value }))
              }
            />
          </label>
          <label className="space-y-2 md:col-span-2">
            <span className="text-sm text-muted-foreground">{t('fleet.fields.description')}</span>
            <Textarea
              className="min-h-24"
              value={form.description}
              onChange={(event) =>
                setForm((current) => ({ ...current, description: event.target.value }))
              }
            />
          </label>
          <label className="space-y-2">
            <span className="text-sm text-muted-foreground">{t('fleet.fields.importance')}</span>
            <Select
              aria-label={t('fleet.fields.importance')}
              selectedKey={String(form.importance ?? '')}
              onSelectionChange={(key) =>
                ((value) =>
                  setForm((current) => ({
                    ...current,
                    importance: value,
                  })))(String(key))
              }
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem id="strat_op">{importanceLabel('strat_op')}</SelectItem>
                <SelectItem id="cta">{importanceLabel('cta')}</SelectItem>
                <SelectItem id="other">{importanceLabel('other')}</SelectItem>
              </SelectContent>
            </Select>
          </label>
          <label className="space-y-2">
            <span className="text-sm text-muted-foreground">{t('fleet.fields.papCount')}</span>
            <Input
              type="number"
              min={0}
              value={String(form.pap_count)}
              onChange={(event) =>
                setForm((current) => ({ ...current, pap_count: Number(event.target.value) }))
              }
            />
          </label>
          <label className="space-y-2">
            <span className="text-sm text-muted-foreground">{t('fleet.fields.fc')}</span>
            <Select
              aria-label={t('fleet.fields.fc')}
              selectedKey={String(form.character_id ?? '')}
              onSelectionChange={(key) =>
                ((value) =>
                  setForm((current) => ({
                    ...current,
                    character_id: value ? Number(value) : '',
                  })))(String(key))
              }
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem id="">{t('fleet.fields.fcPlaceholder')}</SelectItem>
                {characters.map((character) => (
                  <SelectItem
                    key={character.character_id}
                    id={String(character.character_id ?? '')}
                  >
                    {character.character_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <label className="space-y-2">
            <span className="text-sm text-muted-foreground">{t('fleet.fields.fleetConfig')}</span>
            <Select
              aria-label={t('fleet.fields.fleetConfig')}
              selectedKey={String(form.fleet_config_id ?? '')}
              onSelectionChange={(key) =>
                ((value) =>
                  setForm((current) => ({
                    ...current,
                    fleet_config_id: value ? Number(value) : '',
                    // A new fleet with a doctrine defaults to auto-approval unless a mode was chosen.
                    auto_srp_mode:
                      !editingFleet &&
                      value &&
                      !autoSrpModeTouched &&
                      current.auto_srp_mode === 'disabled'
                        ? 'auto_approve'
                        : current.auto_srp_mode,
                  })))(String(key))
              }
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem id="">{t('fleet.fields.fleetConfigPlaceholder')}</SelectItem>
                {fleetConfigs.map((config) => (
                  <SelectItem key={config.id} id={String(config.id ?? '')}>
                    {config.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          {configsLoading ? (
            <span role="status">{t('fleetConfig.loading')}</span>
          ) : configsFailed ? (
            <div role="alert" className="space-y-2 text-destructive">
              <p>{t('fleetConfig.loadFailed')}</p>
              <Button
                type="button"
                variant="outline"
                onPress={() => void loadFleetConfigs(configPage + 1)}
              >
                {t('common.retry')}
              </Button>
            </div>
          ) : fleetConfigs.length < configTotal ? (
            <Button
              type="button"
              variant="outline"
              onPress={() => void loadFleetConfigs(configPage + 1)}
            >
              {t('adminActions.moreConfigs')}
            </Button>
          ) : fleetConfigs.length === 0 ? (
            <p>{t('fleetConfig.empty')}</p>
          ) : null}
          {charactersFailed ? (
            <div role="alert">
              <p>
                {t('fleet.fields.fc')} · {t('httpMsg.requestFailed')}
              </p>
              <Button type="button" variant="outline" onPress={loadCharacters}>
                {t('common.retry')}
              </Button>
            </div>
          ) : null}
          <label className="space-y-2">
            <span className="text-sm text-muted-foreground">{t('fleet.fields.autoSrpMode')}</span>
            <Select
              aria-label={t('fleet.fields.autoSrpMode')}
              selectedKey={String(form.auto_srp_mode ?? '')}
              onSelectionChange={(key) => {
                setAutoSrpModeTouched(true)
                setForm((current) => ({
                  ...current,
                  auto_srp_mode: String(key) as FleetAutoSrpMode,
                }))
              }}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem id="disabled">{t('fleet.autoSrp.disabled')}</SelectItem>
                <SelectItem id="submit_only">{t('fleet.autoSrp.submitOnly')}</SelectItem>
                <SelectItem id="auto_approve">{t('fleet.autoSrp.autoApprove')}</SelectItem>
              </SelectContent>
            </Select>
          </label>
          <label className="space-y-2">
            <span className="text-sm text-muted-foreground">
              {t('fleet.fields.startAt')} · {t('common.localTime')}
            </span>
            <Input
              type="datetime-local"
              value={form.start_at}
              onChange={(event) =>
                setForm((current) => ({ ...current, start_at: event.target.value }))
              }
            />
          </label>
          <label className="space-y-2">
            <span className="text-sm text-muted-foreground">
              {t('fleet.fields.endAt')} · {t('common.localTime')}
            </span>
            <Input
              type="datetime-local"
              value={form.end_at}
              onChange={(event) =>
                setForm((current) => ({ ...current, end_at: event.target.value }))
              }
            />
          </label>
          {!editingFleet ? (
            <>
              <div className="flex items-center gap-2 md:col-span-2">
                <Checkbox
                  aria-labelledby="fleet-create-ping-label"
                  isDisabled={saving}
                  isSelected={form.send_ping}
                  onChange={(checked) =>
                    setForm((current) => ({ ...current, send_ping: checked === true }))
                  }
                />
                <span id="fleet-create-ping-label" className="text-sm text-muted-foreground">
                  {t('fleet.fields.sendPing')}
                </span>
              </div>
              <div className="flex items-start gap-2 md:col-span-2">
                <Checkbox
                  aria-labelledby="fleet-create-qq-ping-label"
                  aria-describedby="fleet-create-qq-ping-hint"
                  isDisabled={saving}
                  isSelected={form.send_qq_ping}
                  onChange={(checked) =>
                    setForm((current) => ({ ...current, send_qq_ping: checked === true }))
                  }
                />
                <div className="space-y-1 text-sm text-muted-foreground">
                  <p id="fleet-create-qq-ping-label">{t('fleet.qqPing.createOption')}</p>
                  <p id="fleet-create-qq-ping-hint" className="text-xs">
                    {t('fleet.qqPing.createHint')}
                  </p>
                </div>
              </div>
            </>
          ) : null}
        </fieldset>
      </FormDialog>
    </section>
  )
}
