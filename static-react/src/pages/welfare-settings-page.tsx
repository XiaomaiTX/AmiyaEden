import { confirmAction } from '@/feedback/service'
import { Tabs, TabsContent, TabsTrigger, TabsList } from '@/components/ui/tabs'
import { DataTable } from '@/components/ui/data-table'
import { useBusinessPage } from '@/hooks/use-business-page'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useCallback, useState } from 'react'
import {
  adminCreateWelfare,
  adminDeleteWelfare,
  adminListWelfares,
  adminReorderWelfares,
  adminUpdateWelfare,
  adminGetWelfareSettings,
  adminUpdateWelfareSettings,
  uploadEvidence,
} from '@/api/generated/client'
import { unwrapContract } from '@/api/response'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { useI18n } from '@/i18n'
import type {
  WelfareSettings as AutoApproveConfig,
  WelfareItem,
  WelfareCreateInput as CreateParams,
} from '@/api/generated/client'
import { FormDialog } from '@/components/ui/form-dialog'

function getErrorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback
}

export function WelfareSettingsPage() {
  const { t } = useI18n()

  const [error, setError] = useState<string | null>(null)

  const [draft, setConfig] = useState<AutoApproveConfig | null>(null)
  const [activeTab, setActiveTab] = useState<'welfares' | 'config'>('welfares')
  const [dialogVisible, setDialogVisible] = useState(false)
  const [editingId, setEditingId] = useState(0)
  const [saving, setSaving] = useState(false)
  const [configSaving, setConfigSaving] = useState(false)
  const [exampleUploading, setExampleUploading] = useState(false)
  const [form, setForm] = useState<CreateParams>({
    name: '',
    description: '',
    dist_mode: 'per_user',
    pay_by_fuxi_coin: null,
    require_skill_plan: false,
    skill_plan_ids: [],
    max_char_age_months: null,
    minimum_pap: null,
    minimum_fuxi_legion_years: null,
    require_evidence: false,
    example_evidence: '',
    status: 1,
    sort_order: 0,
  })

  const [page, setPage] = useState(1)
  const listRequest = useCallback(
    () => unwrapContract(adminListWelfares({ current: page, size: 200 }), 'list welfares failed'),
    [page]
  )
  const configRequest = useCallback(
    () => unwrapContract(adminGetWelfareSettings(), 'fetch welfare config failed'),
    []
  )
  const list = useBusinessPage(listRequest)
  const settings = useBusinessPage(configRequest)
  const config = draft ?? settings.data
  const orderedItems = [...(list.data?.list ?? [])].sort((a, b) => a.sort_order - b.sort_order)
  const current = activeTab === 'config' ? settings : list
  const [moving, setMoving] = useState(false)
  const openCreate = () => {
    setEditingId(0)
    setForm({
      name: '',
      description: '',
      dist_mode: 'per_user',
      pay_by_fuxi_coin: null,
      require_skill_plan: false,
      skill_plan_ids: [],
      max_char_age_months: null,
      minimum_pap: null,
      minimum_fuxi_legion_years: null,
      require_evidence: false,
      example_evidence: '',
      status: 1,
      sort_order: list.data?.total ?? orderedItems.length,
    })
    setDialogVisible(true)
  }

  const openEdit = (item: WelfareItem) => {
    setEditingId(item.id)
    setForm({
      name: item.name,
      description: item.description,
      dist_mode: item.dist_mode,
      pay_by_fuxi_coin: item.pay_by_fuxi_coin,
      require_skill_plan: item.require_skill_plan,
      skill_plan_ids: item.skill_plan_ids ?? [],
      max_char_age_months: item.max_char_age_months,
      minimum_pap: item.minimum_pap,
      minimum_fuxi_legion_years: item.minimum_fuxi_legion_years,
      require_evidence: item.require_evidence,
      example_evidence: item.example_evidence,
      status: item.status,
      sort_order: item.sort_order,
    })
    setDialogVisible(true)
  }

  const save = async () => {
    if (!form.name.trim()) {
      setError(t('welfareSettings.required'))
      return
    }

    setSaving(true)
    try {
      const payload = {
        ...form,
        skill_plan_ids: form.require_skill_plan ? (form.skill_plan_ids ?? []) : [],
        example_evidence: form.require_evidence ? (form.example_evidence ?? '') : '',
      }
      if (editingId > 0) {
        await unwrapContract(
          adminUpdateWelfare({ id: editingId, ...payload }),
          'update welfare failed'
        )
      } else {
        await unwrapContract(adminCreateWelfare(payload), 'create welfare failed')
      }
      setDialogVisible(false)
      list.retry()
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, t('welfareSettings.saveFailed')))
    } finally {
      setSaving(false)
    }
  }

  const remove = async (id: number, name: string) => {
    if (
      !(await confirmAction({
        title: t('common.delete'),
        message: `${name} #${id} · ${t('welfareSettings.deleteConfirm')}`,
        confirmText: t('common.delete'),
        cancelText: t('common.cancel'),
      }))
    )
      return
    try {
      await unwrapContract(adminDeleteWelfare({ id }), 'delete welfare failed')
      list.retry()
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, t('welfareSettings.deleteFailed')))
    }
  }

  const moveItem = async (id: number, direction: 'up' | 'down') => {
    const currentIndex = orderedItems.findIndex((item) => item.id === id)
    if (currentIndex < 0) return

    const nextItems = [...orderedItems]
    const swapIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1
    if (swapIndex < 0 || swapIndex >= nextItems.length) return

    const [moved] = nextItems.splice(currentIndex, 1)
    nextItems.splice(swapIndex, 0, moved)
    setMoving(true)
    try {
      await unwrapContract(
        adminReorderWelfares({ ids: nextItems.map((item) => item.id) }),
        'reorder welfare failed'
      )
      list.retry()
    } catch (e) {
      setError(getErrorMessage(e, t('welfareSettings.saveFailed')))
    } finally {
      setMoving(false)
    }
  }

  const handleExampleUpload = async (file: File) => {
    setExampleUploading(true)
    try {
      const data = await unwrapContract(uploadEvidence({ file }), 'upload image failed')
      setForm((current) => ({ ...current, example_evidence: data.url }))
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, t('welfareSettings.uploadFailed')))
    } finally {
      setExampleUploading(false)
    }
  }

  const saveConfig = async () => {
    if (!config) return
    setConfigSaving(true)
    try {
      const nextConfig = await unwrapContract(
        adminUpdateWelfareSettings({
          auto_approve_fuxi_coin_threshold: config.auto_approve_fuxi_coin_threshold,
        }),
        'update welfare config failed'
      )
      setConfig(nextConfig)
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, t('welfareSettings.saveFailed')))
    } finally {
      setConfigSaving(false)
    }
  }

  return (
    <section className="space-y-4">
      <div className="rounded-lg border bg-card p-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold">{t('welfareSettings.title')}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{t('welfareSettings.subtitle')}</p>
          </div>
          <Button type="button" onClick={openCreate}>
            {t('welfareSettings.create')}
          </Button>
        </div>
      </div>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <Tabs
        selectedKey={activeTab}
        onSelectionChange={(key) => setActiveTab(key === 'config' ? 'config' : 'welfares')}
      >
        <TabsList
          className="max-w-full flex-wrap group-data-horizontal/tabs:h-auto"
          aria-label={t('welfareSettings.title')}
        >
          <TabsTrigger id="welfares">{t('welfareSettings.welfareListTab')}</TabsTrigger>
          <TabsTrigger id="config">{t('welfareSettings.autoApproveConfigTab')}</TabsTrigger>
        </TabsList>
        {activeTab === 'config' && current.loading && <p>{t('welfareSettings.loading')}</p>}
        {activeTab === 'config' && current.failed && (
          <p role="alert">
            {t('welfareSettings.loadFailed')}
            <Button onPress={current.retry}>{t('businessList.retry')}</Button>
          </p>
        )}
        <TabsContent id="welfares" className="min-w-0">
          <DataTable
            ariaLabel={t('welfareSettings.welfareListTab')}
            data={orderedItems}
            getRowId={(row) => String(row.id)}
            loading={list.loading || moving}
            loadingText={t('welfareSettings.loading')}
            emptyText={t('welfareSettings.empty')}
            error={list.failed ? t('welfareSettings.loadFailed') : null}
            onRetry={list.retry}
            pagination={
              list.data
                ? { page, pageSize: 200, total: list.data.total, onPageChange: setPage }
                : undefined
            }
            columns={[
              {
                id: 'number',
                header: '#',
                cell: ({ row: { index } }) => (page - 1) * 200 + index + 1,
              },
              {
                id: 'name',
                header: t('welfareSettings.columns.name'),
                cell: ({ row: { original: item } }) => (
                  <>
                    <div className="font-medium">{item.name}</div>
                    <div className="text-xs text-muted-foreground">{item.description || '-'}</div>
                  </>
                ),
              },
              {
                id: 'mode',
                header: t('welfareSettings.columns.mode'),
                cell: ({ row: { original: item } }) => item.dist_mode,
              },
              {
                id: 'status',
                header: t('welfareSettings.columns.status'),
                cell: ({ row: { original: item } }) => item.status,
              },
              {
                id: 'sort',
                header: t('welfareSettings.columns.sort'),
                cell: ({ row: { original: item } }) => item.sort_order,
              },
              {
                id: 'actions',
                header: t('welfareSettings.columns.actions'),
                cell: ({ row: { original: item, index } }) => (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      isDisabled={moving || index === 0}
                      onClick={() => void moveItem(item.id, 'up')}
                    >
                      {t('welfareSettings.moveUp')}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      isDisabled={moving || index === orderedItems.length - 1}
                      onClick={() => void moveItem(item.id, 'down')}
                    >
                      {t('welfareSettings.moveDown')}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => openEdit(item)}
                    >
                      {t('common.edit')}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void remove(item.id, item.name)}
                    >
                      {t('common.delete')}
                    </Button>
                  </div>
                ),
              },
            ]}
          />
        </TabsContent>
        <TabsContent id="config">
          {config ? (
            <div className="mt-4 max-w-lg space-y-4">
              <label className="space-y-2 block">
                <span className="text-sm text-muted-foreground">
                  {t('welfareSettings.autoApproveThreshold')}
                </span>
                <Input
                  type="number"
                  value={String(config?.auto_approve_fuxi_coin_threshold ?? 0)}
                  onChange={(event) =>
                    setConfig({
                      ...config,
                      auto_approve_fuxi_coin_threshold: Number(event.target.value),
                    })
                  }
                />
              </label>
              <Button
                type="button"
                onClick={() => void saveConfig()}
                isDisabled={configSaving || !config}
              >
                {configSaving ? t('welfareSettings.saving') : t('welfareSettings.saveConfig')}
              </Button>
            </div>
          ) : null}
        </TabsContent>
      </Tabs>

      {dialogVisible ? (
        <FormDialog
          open={dialogVisible}
          title={editingId > 0 ? t('welfareSettings.edit') : t('welfareSettings.create')}
          onClose={() => setDialogVisible(false)}
          closeLabel={t('common.close')}
          widthClass="w-full sm:max-w-2xl"
        >
          <div className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              <label className="space-y-2 md:col-span-2">
                <span className="text-sm text-muted-foreground">
                  {t('welfareSettings.columns.name')}
                </span>
                <Input
                  value={form.name ?? ''}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, name: event.target.value }))
                  }
                />
              </label>
              <label className="space-y-2 md:col-span-2">
                <span className="text-sm text-muted-foreground">
                  {t('welfareSettings.columns.description')}
                </span>
                <Textarea
                  className="min-h-24"
                  value={form.description ?? ''}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, description: event.target.value }))
                  }
                />
              </label>
              <label className="space-y-2">
                <span className="text-sm text-muted-foreground">
                  {t('welfareSettings.columns.mode')}
                </span>
                <Select
                  selectedKey={String(form.dist_mode ?? '')}
                  onSelectionChange={(key) =>
                    ((value) =>
                      setForm((current) => ({
                        ...current,
                        dist_mode: value as 'per_user' | 'per_character',
                      })))(String(key))
                  }
                >
                  <SelectTrigger className="h-10">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem id="per_user">{t('welfareSettings.distModePerUser')}</SelectItem>
                    <SelectItem id="per_character">
                      {t('welfareSettings.distModePerCharacter')}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </label>
              <label className="space-y-2">
                <span className="text-sm text-muted-foreground">
                  {t('welfareSettings.columns.status')}
                </span>
                <Select
                  selectedKey={String(form.status ?? 1)}
                  onSelectionChange={(key) =>
                    ((value) => setForm((current) => ({ ...current, status: Number(value) })))(
                      String(key)
                    )
                  }
                >
                  <SelectTrigger className="h-10">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem id="1">{t('welfareSettings.statusActive')}</SelectItem>
                    <SelectItem id="0">{t('welfareSettings.statusDisabled')}</SelectItem>
                  </SelectContent>
                </Select>
              </label>
              <label className="space-y-2">
                <span className="text-sm text-muted-foreground">
                  {t('welfareSettings.payByFuxiCoin')}
                </span>
                <Input
                  type="number"
                  value={String(form.pay_by_fuxi_coin ?? '')}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      pay_by_fuxi_coin: event.target.value ? Number(event.target.value) : null,
                    }))
                  }
                />
              </label>
              <label className="space-y-2">
                <span className="text-sm text-muted-foreground">
                  {t('welfareSettings.sortOrder')}
                </span>
                <Input
                  type="number"
                  value={String(form.sort_order ?? 0)}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, sort_order: Number(event.target.value) }))
                  }
                />
              </label>
              <label className="flex items-center gap-2">
                <Checkbox
                  isSelected={Boolean(form.require_skill_plan)}
                  onChange={(selected) =>
                    setForm((current) => ({ ...current, require_skill_plan: selected === true }))
                  }
                />
                <span className="text-sm text-muted-foreground">
                  {t('welfareSettings.requireSkillPlan')}
                </span>
              </label>
              <label className="flex items-center gap-2">
                <Checkbox
                  isSelected={Boolean(form.require_evidence)}
                  onChange={(selected) =>
                    setForm((current) => ({ ...current, require_evidence: selected === true }))
                  }
                />
                <span className="text-sm text-muted-foreground">
                  {t('welfareSettings.requireEvidence')}
                </span>
              </label>
              <label className="space-y-2 md:col-span-2">
                <span className="text-sm text-muted-foreground">
                  {t('welfareSettings.exampleEvidence')}
                </span>
                <Input
                  type="file"
                  accept="image/*"
                  disabled={exampleUploading}
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    if (file) void handleExampleUpload(file)
                  }}
                />
                {form.example_evidence ? (
                  <img src={form.example_evidence} alt="" className="max-h-36 rounded border" />
                ) : null}
              </label>
            </div>
            <div className="flex justify-end gap-3">
              <Button type="button" variant="outline" onClick={() => setDialogVisible(false)}>
                {t('common.cancel')}
              </Button>
              <Button type="button" onClick={() => void save()} isDisabled={saving}>
                {saving ? t('welfareSettings.saving') : t('common.confirm')}
              </Button>
            </div>
          </div>
        </FormDialog>
      ) : null}
    </section>
  )
}
