import { confirmAction } from '@/feedback/service'
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from '@/components/ui/table'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { listSrpShipPrices } from '@/api/generated/client'
import {
  deleteSrpShipPrice,
  getSrpConfig,
  updateSrpConfig,
  upsertSrpShipPrice,
} from '@/api/generated/client'
import { unwrapContract } from '@/api/response'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useI18n } from '@/i18n'
import { formatIskSmart } from '@/lib/isk'
import type {
  SrpShipPrice as ShipPrice,
  SrpConfig,
  SrpShipPriceInput as UpsertShipPriceParams,
} from '@/api/generated/client'
import { FormDialog } from '@/components/ui/form-dialog'

function getErrorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback
}

export function SrpPricesPage() {
  const { t } = useI18n()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [prices, setPrices] = useState<ShipPrice[]>([])
  const [keyword, setKeyword] = useState('')
  const [config, setConfig] = useState<SrpConfig>({ amount_limit: 0 })
  const [dialogVisible, setDialogVisible] = useState(false)
  const [editingId, setEditingId] = useState(0)
  const [saving, setSaving] = useState(false)
  const [configSaving, setConfigSaving] = useState(false)
  const [form, setForm] = useState<UpsertShipPriceParams>({
    ship_type_id: 0,
    ship_name: '',
    amount: 0,
  })

  const loadData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [priceList, configData] = await Promise.all([
        unwrapContract(
          listSrpShipPrices(keyword.trim() ? { keyword: keyword.trim() } : undefined),
          'fetch ship prices failed'
        ).then((data) => data ?? []),
        unwrapContract(getSrpConfig(), 'fetch srp config failed'),
      ])
      setPrices(priceList ?? [])
      setConfig(configData)
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, t('srpPrices.loadFailed')))
      setPrices([])
    } finally {
      setLoading(false)
    }
  }, [keyword, t])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadData()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [loadData])

  const orderedPrices = useMemo(
    () => [...prices].sort((left, right) => left.ship_type_id - right.ship_type_id),
    [prices]
  )

  const openCreate = () => {
    setEditingId(0)
    setForm({ ship_type_id: 0, ship_name: '', amount: 0 })
    setDialogVisible(true)
  }

  const openEdit = (row: ShipPrice) => {
    setEditingId(row.id)
    setForm({
      id: row.id,
      ship_type_id: row.ship_type_id,
      ship_name: row.ship_name,
      amount: row.amount,
    })
    setDialogVisible(true)
  }

  const save = async () => {
    if (!form.ship_type_id || !form.ship_name.trim()) {
      setError(t('srpPrices.required'))
      return
    }

    setSaving(true)
    try {
      await unwrapContract(
        upsertSrpShipPrice({
          ...form,
          ship_type_id: Number(form.ship_type_id),
          ship_name: form.ship_name.trim(),
        }),
        'upsert ship price failed'
      )
      setDialogVisible(false)
      await loadData()
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, t('srpPrices.saveFailed')))
    } finally {
      setSaving(false)
    }
  }

  const remove = async (id: number, name: string) => {
    if (
      !(await confirmAction({
        title: t('common.delete'),
        message: `${name} #${id} · ${t('srpPrices.deleteConfirm')}`,
        confirmText: t('common.delete'),
        cancelText: t('common.cancel'),
      }))
    )
      return
    try {
      await unwrapContract(deleteSrpShipPrice(id), 'delete ship price failed')
      await loadData()
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, t('srpPrices.deleteFailed')))
    }
  }

  const saveConfig = async () => {
    setConfigSaving(true)
    try {
      await unwrapContract(updateSrpConfig(config), 'update srp config failed')
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, t('srpPrices.configSaveFailed')))
    } finally {
      setConfigSaving(false)
    }
  }

  return (
    <section className="space-y-4">
      <div className="rounded-lg border bg-card p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h1 className="text-xl font-semibold">{t('srpPrices.title')}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{t('srpPrices.subtitle')}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              className="w-full sm:w-64"
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              placeholder={t('srpPrices.searchPlaceholder')}
            />
            <Button type="button" onClick={openCreate}>
              {t('srpPrices.addPrice')}
            </Button>
            <Button type="button" variant="outline" onClick={() => void loadData()}>
              {t('common.refresh')}
            </Button>
          </div>
        </div>
      </div>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {loading ? <p className="text-sm text-muted-foreground">{t('srpPrices.loading')}</p> : null}

      <div className="grid items-start gap-4 xl:grid-cols-3">
        <div className="rounded-lg border bg-card p-5 xl:col-span-2">
          <h2 className="text-lg font-semibold">{t('srpPrices.priceListTitle')}</h2>
          <div className="mt-4 overflow-x-auto">
            <Table className="min-w-full text-sm">
              <TableHeader>
                <TableRow className="border-b bg-muted/40 text-left">
                  <TableHead className="px-3 py-2">{t('common.id')}</TableHead>
                  <TableHead className="px-3 py-2">{t('srpPrices.columns.typeId')}</TableHead>
                  <TableHead className="px-3 py-2">{t('srpPrices.columns.name')}</TableHead>
                  <TableHead className="px-3 py-2 text-right">
                    {t('srpPrices.columns.amount')}
                  </TableHead>
                  <TableHead className="w-px px-3 py-2 whitespace-nowrap">
                    {t('srpPrices.columns.actions')}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {orderedPrices.map((price) => (
                  <TableRow key={price.id} className="border-b">
                    <TableCell className="px-3 py-2 tabular-nums">{price.id}</TableCell>
                    <TableCell className="px-3 py-2 tabular-nums">{price.ship_type_id}</TableCell>
                    <TableCell className="px-3 py-2">{price.ship_name}</TableCell>
                    <TableCell className="px-3 py-2 text-right font-medium tabular-nums whitespace-nowrap">
                      {formatIskSmart(price.amount)} {t('common.isk')}
                    </TableCell>
                    <TableCell className="px-3 py-2 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => openEdit(price)}
                        >
                          {t('common.edit')}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => void remove(price.id, price.ship_name)}
                        >
                          {t('common.delete')}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
                {!loading && orderedPrices.length === 0 ? (
                  <TableRow>
                    <TableCell className="px-3 py-6 text-center text-muted-foreground" colSpan={5}>
                      {t('srpPrices.empty')}
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
          </div>
        </div>

        <div className="rounded-lg border bg-card p-5">
          <h2 className="text-lg font-semibold">{t('srpPrices.configTitle')}</h2>
          <div className="mt-4 space-y-4">
            <label className="block space-y-2">
              <span className="text-sm text-muted-foreground">
                {t('srpPrices.configAmountLimit')}
              </span>
              <Input
                type="number"
                value={String(config.amount_limit)}
                onChange={(event) =>
                  setConfig((current) => ({ ...current, amount_limit: Number(event.target.value) }))
                }
              />
            </label>
            <div className="flex justify-end">
              <Button type="button" onClick={() => void saveConfig()} isDisabled={configSaving}>
                {configSaving ? t('srpPrices.saving') : t('srpPrices.saveConfig')}
              </Button>
            </div>
          </div>
        </div>
      </div>

      {dialogVisible ? (
        <FormDialog
          open={dialogVisible}
          title={editingId > 0 ? t('srpPrices.editDialog') : t('srpPrices.addDialog')}
          onClose={() => setDialogVisible(false)}
          closeLabel={t('common.close')}
        >
          <div className="space-y-4">
            <label className="space-y-2 block">
              <span className="text-sm text-muted-foreground">{t('srpPrices.fields.typeId')}</span>
              <Input
                type="number"
                value={String(form.ship_type_id ?? 0)}
                onChange={(event) =>
                  setForm((current) => ({ ...current, ship_type_id: Number(event.target.value) }))
                }
              />
            </label>
            <label className="space-y-2 block">
              <span className="text-sm text-muted-foreground">{t('srpPrices.fields.name')}</span>
              <Input
                value={form.ship_name ?? ''}
                onChange={(event) =>
                  setForm((current) => ({ ...current, ship_name: event.target.value }))
                }
              />
            </label>
            <label className="space-y-2 block">
              <span className="text-sm text-muted-foreground">{t('srpPrices.fields.amount')}</span>
              <Input
                type="number"
                value={String(form.amount ?? 0)}
                onChange={(event) =>
                  setForm((current) => ({ ...current, amount: Number(event.target.value) }))
                }
              />
            </label>
            <div className="flex justify-end gap-3">
              <Button type="button" variant="outline" onClick={() => setDialogVisible(false)}>
                {t('common.cancel')}
              </Button>
              <Button type="button" onClick={() => void save()} isDisabled={saving}>
                {saving ? t('srpPrices.saving') : t('common.confirm')}
              </Button>
            </div>
          </div>
        </FormDialog>
      ) : null}
    </section>
  )
}
