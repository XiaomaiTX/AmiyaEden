import { confirmAction } from '@/feedback/service'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  createFleetConfig,
  deleteFleetConfig,
  getFleetConfig,
  getFittingEFT,
  listFleetConfigs,
  updateFleetConfig,
} from '@/api/generated/client'
import { unwrapContract } from '@/api/response'
import { Button } from '@/components/ui/button'
import { DataTable, type ColumnDef } from '@/components/ui/data-table'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useI18n } from '@/i18n'
import { useSessionStore } from '@/stores'
import type { FittingReq } from '@/types/api/fleet-config'
import type { FleetConfigRecord as FleetConfigItem } from '@/api/generated/client'
import { FormDialog } from '@/components/ui/form-dialog'
import { formatDateTime, getErrorMessage } from './shop-page-utils'

type FittingFormState = FittingReq

type FleetConfigFormState = {
  name: string
  description: string
  fittings: FittingFormState[]
}

const defaultFormState: FleetConfigFormState = {
  name: '',
  description: '',
  fittings: [],
}

export function OperationFleetConfigsPage() {
  const { t } = useI18n()
  const roles = useSessionStore((state) => state.roles)
  const canManage = roles.some((role) => ['super_admin', 'admin', 'senior_fc'].includes(role))
  const [listError, setListError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [configs, setConfigs] = useState<FleetConfigItem[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [refreshSeed, setRefreshSeed] = useState(0)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [dialogLoading, setDialogLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [editingConfig, setEditingConfig] = useState<FleetConfigItem | null>(null)
  const [form, setForm] = useState<FleetConfigFormState>(defaultFormState)

  const loadData = useCallback(async () => {
    setListError(null)
    setLoading(true)
    setError(null)
    try {
      const response = await unwrapContract(
        listFleetConfigs({ current: page, size: pageSize }),
        'fetch fleet config list failed'
      )
      setConfigs(response.list ?? [])
      setTotal(response.total ?? 0)
      setPage(response.page ?? page)
      setPageSize(response.pageSize ?? pageSize)
    } catch (caughtError) {
      setListError(getErrorMessage(caughtError, t('fleetConfig.loadFailed')))
      setConfigs([])
      setTotal(0)
    } finally {
      setLoading(false)
    }
  }, [page, pageSize, t])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadData()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [loadData, refreshSeed])

  const openCreateDialog = useCallback(() => {
    setEditingConfig(null)
    setForm(defaultFormState)
    setDialogOpen(true)
  }, [])

  const openEditDialog = useCallback(
    async (config: FleetConfigItem) => {
      setEditingConfig(config)
      setDialogOpen(true)
      setDialogLoading(true)
      try {
        const [detail, eft] = await Promise.all([
          unwrapContract(getFleetConfig(config.id), 'fetch fleet config detail failed'),
          unwrapContract(
            getFittingEFT(config.id, { lang: 'en' }),
            'fetch fleet config eft failed'
          ).catch(() => null),
        ])
        const eftMap = new Map<number, string>()
        eft?.fittings?.forEach((item) => {
          eftMap.set(item.id, item.eft)
        })

        setForm({
          name: detail.name,
          description: detail.description ?? '',
          fittings: (detail.fittings ?? []).map((fitting) => ({
            id: fitting.id,
            fitting_name: fitting.fitting_name,
            eft: eftMap.get(fitting.id) ?? '',
            srp_amount: fitting.srp_amount,
          })),
        })
      } catch (caughtError) {
        setError(getErrorMessage(caughtError, t('fleetConfig.loadFailed')))
        setDialogOpen(false)
        setEditingConfig(null)
      } finally {
        setDialogLoading(false)
      }
    },
    [t]
  )

  const addFitting = useCallback(() => {
    setForm((current) => ({
      ...current,
      fittings: [...current.fittings, { fitting_name: '', eft: '', srp_amount: 0 }],
    }))
  }, [])

  const removeFitting = useCallback((index: number) => {
    setForm((current) => ({
      ...current,
      fittings: current.fittings.filter((_, currentIndex) => currentIndex !== index),
    }))
  }, [])

  const submit = useCallback(async () => {
    if (!form.name.trim()) {
      setError(t('fleetConfig.requiredName'))
      return
    }
    if (form.fittings.length === 0) {
      setError(t('fleetConfig.noFittings'))
      return
    }

    setSaving(true)
    setError(null)
    try {
      const payload = {
        name: form.name.trim(),
        description: form.description.trim() || undefined,
        fittings: form.fittings.map((fitting) => ({
          id: fitting.id,
          fitting_name: fitting.fitting_name.trim(),
          eft: fitting.eft.trim(),
          srp_amount: fitting.srp_amount,
        })),
      }

      if (editingConfig) {
        await unwrapContract(
          updateFleetConfig(editingConfig.id, payload),
          'update fleet config failed'
        )
      } else {
        await unwrapContract(createFleetConfig(payload), 'create fleet config failed')
      }

      setDialogOpen(false)
      setEditingConfig(null)
      setForm(defaultFormState)
      setRefreshSeed((current) => current + 1)
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, t('fleetConfig.operationFailed')))
    } finally {
      setSaving(false)
    }
  }, [editingConfig, form, t])

  const handleDelete = useCallback(
    async (config: FleetConfigItem) => {
      if (
        !(await confirmAction({
          title: t('adminActions.deleteConfig'),
          message: t('fleetConfig.deleteConfirm', { name: config.name }),
          confirmText: t('adminActions.deleteConfig'),
          cancelText: t('common.cancel'),
        }))
      ) {
        return
      }

      try {
        await unwrapContract(deleteFleetConfig(config.id), 'delete fleet config failed')
        setRefreshSeed((current) => current + 1)
      } catch (caughtError) {
        setError(getErrorMessage(caughtError, t('fleetConfig.deleteFailed')))
      }
    },
    [t]
  )

  const columns = useMemo<ColumnDef<FleetConfigItem>[]>(
    () => [
      {
        accessorKey: 'name',
        header: t('fleetConfig.fields.name'),
        cell: ({ row }) =>
          canManage ? (
            <Button
              type="button"
              variant="link"
              className="h-auto p-0 font-medium"
              onClick={() => void openEditDialog(row.original)}
            >
              {row.original.name}
            </Button>
          ) : (
            <span className="font-medium">{row.original.name}</span>
          ),
      },
      {
        accessorKey: 'description',
        header: t('fleetConfig.fields.description'),
        cell: ({ row }) => (
          <div className="line-clamp-2 text-sm">{row.original.description || '-'}</div>
        ),
      },
      {
        id: 'fittings',
        header: t('fleetConfig.fields.fittings'),
        cell: ({ row }) => row.original.fittings?.length ?? 0,
      },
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
              onClick={() => void openEditDialog(row.original)}
              isDisabled={!canManage}
            >
              {t('common.edit')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void handleDelete(row.original)}
              isDisabled={!canManage}
            >
              {t('common.delete')}
            </Button>
          </div>
        ),
      },
    ],
    [canManage, handleDelete, openEditDialog, t]
  )

  return (
    <section className="space-y-4">
      <div className="rounded-lg border bg-card p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h1 className="text-xl font-semibold">{t('fleetConfig.title')}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{t('fleetConfig.subtitle')}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => setRefreshSeed((current) => current + 1)}
            >
              {t('common.refresh')}
            </Button>
            <Button type="button" onClick={openCreateDialog} isDisabled={!canManage}>
              {t('fleetConfig.create')}
            </Button>
          </div>
        </div>
      </div>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}

      <DataTable
        ariaLabel={t('fleetConfig.title')}
        onRetry={loadData}
        columns={columns}
        data={configs}
        getRowId={(config) => String(config.id)}
        loading={loading}
        error={listError}
        loadingText={t('fleetConfig.loading')}
        emptyText={t('fleetConfig.empty')}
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
        title={editingConfig ? t('fleetConfig.edit') : t('fleetConfig.create')}
        onClose={() => {
          setDialogOpen(false)
          setEditingConfig(null)
          setForm(defaultFormState)
        }}
        closeLabel={t('common.close')}
        widthClass="w-full sm:max-w-4xl"
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setDialogOpen(false)
                setEditingConfig(null)
                setForm(defaultFormState)
              }}
              isDisabled={saving}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              onClick={() => void submit()}
              isDisabled={saving || dialogLoading}
            >
              {saving ? t('fleetConfig.saving') : t('common.confirm')}
            </Button>
          </>
        }
      >
        {dialogLoading ? (
          <p className="text-sm text-muted-foreground">{t('fleetConfig.loadingDetail')}</p>
        ) : null}
        <div className="grid gap-4">
          <label className="space-y-2">
            <span className="text-sm text-muted-foreground">{t('fleetConfig.fields.name')}</span>
            <Input
              value={form.name}
              onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
            />
          </label>
          <label className="space-y-2">
            <span className="text-sm text-muted-foreground">
              {t('fleetConfig.fields.description')}
            </span>
            <Textarea
              className="min-h-24"
              value={form.description}
              onChange={(event) =>
                setForm((current) => ({ ...current, description: event.target.value }))
              }
            />
          </label>

          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-medium">{t('fleetConfig.fields.fittings')}</h3>
            <Button type="button" variant="outline" onClick={addFitting}>
              {t('fleetConfig.addFitting')}
            </Button>
          </div>

          <div className="space-y-3">
            {form.fittings.map((fitting, index) => (
              <div key={fitting.id ?? index} className="rounded-lg border p-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="font-medium">
                    {fitting.fitting_name || `${t('fleetConfig.newFitting')} ${index + 1}`}
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => removeFitting(index)}
                  >
                    {t('common.delete')}
                  </Button>
                </div>
                <div className="mt-3 grid gap-3 md:grid-cols-3">
                  <label className="space-y-2 md:col-span-1">
                    <span className="text-sm text-muted-foreground">
                      {t('fleetConfig.fields.fittingName')}
                    </span>
                    <Input
                      value={fitting.fitting_name}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          fittings: current.fittings.map((item, currentIndex) =>
                            currentIndex === index
                              ? { ...item, fitting_name: event.target.value }
                              : item
                          ),
                        }))
                      }
                    />
                  </label>
                  <label className="space-y-2 md:col-span-1">
                    <span className="text-sm text-muted-foreground">
                      {t('fleetConfig.fields.srpAmount')}
                    </span>
                    <Input
                      type="number"
                      min={0}
                      value={String(fitting.srp_amount)}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          fittings: current.fittings.map((item, currentIndex) =>
                            currentIndex === index
                              ? { ...item, srp_amount: Number(event.target.value) }
                              : item
                          ),
                        }))
                      }
                    />
                  </label>
                  <label className="space-y-2 md:col-span-1">
                    <span className="text-sm text-muted-foreground">
                      {t('fleetConfig.fields.eft')}
                    </span>
                    <Textarea
                      className="min-h-28 font-mono"
                      value={fitting.eft}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          fittings: current.fittings.map((item, currentIndex) =>
                            currentIndex === index ? { ...item, eft: event.target.value } : item
                          ),
                        }))
                      }
                    />
                  </label>
                </div>
              </div>
            ))}
          </div>
        </div>
      </FormDialog>
    </section>
  )
}
