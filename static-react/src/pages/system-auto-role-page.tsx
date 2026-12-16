import { confirmAction } from '@/feedback/service'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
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
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  createEsiRoleMapping as createEsiRoleMappingRequest,
  createEsiTitleMapping,
  deleteAutoRoleEsiRoleMapping,
  deleteAutoRoleEsiTitleMapping,
  getAllEsiRoles,
  listCorpTitles,
  listEsiRoleMappings,
  listEsiTitleMappings,
  listRoleDefinitions,
  triggerAutoRoleSync,
} from '@/api/generated/client'
import { unwrapContract } from '@/api/response'
import { notifyError, notifySuccess } from '@/feedback'
import { useI18n } from '@/i18n'
import type {
  AutoRoleCorpTitle,
  AutoRoleEsiRoleMapping,
  AutoRoleEsiTitleMapping,
  SystemRoleDefinition,
} from '@/api/generated/client'
import { FormDialog } from '@/components/ui/form-dialog'
import { formatDateTime } from './shop-page-utils'

type AutoRoleTab = 'esi-role' | 'title'

type EsiRoleFormState = {
  esi_role: string
  role_code: string
}

type TitleFormState = {
  title_key: string
  corporation_id: number
  title_id: number
  title_name: string
  role_code: string
}

const defaultEsiRoleForm: EsiRoleFormState = {
  esi_role: '',
  role_code: '',
}

const defaultTitleForm: TitleFormState = {
  title_key: '',
  corporation_id: 0,
  title_id: 0,
  title_name: '',
  role_code: '',
}

export function SystemAutoRolePage() {
  const { t } = useI18n()
  const [activeTab, setActiveTab] = useState<AutoRoleTab>('esi-role')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [esiRoles, setEsiRoles] = useState<string[]>([])
  const [roleDefinitions, setRoleDefinitions] = useState<SystemRoleDefinition[]>([])
  const [corpTitles, setCorpTitles] = useState<AutoRoleCorpTitle[]>([])
  const [esiRoleMappings, setEsiRoleMappings] = useState<AutoRoleEsiRoleMapping[]>([])
  const [titleMappings, setTitleMappings] = useState<AutoRoleEsiTitleMapping[]>([])
  const [syncing, setSyncing] = useState(false)
  const [esiRoleDialogOpen, setEsiRoleDialogOpen] = useState(false)
  const [titleDialogOpen, setTitleDialogOpen] = useState(false)
  const [esiRoleSaving, setEsiRoleSaving] = useState(false)
  const [titleSaving, setTitleSaving] = useState(false)
  const [esiRoleForm, setEsiRoleForm] = useState<EsiRoleFormState>(defaultEsiRoleForm)
  const [titleForm, setTitleForm] = useState<TitleFormState>(defaultTitleForm)

  const systemRoles = useMemo(
    () =>
      roleDefinitions
        .filter((role) => !['super_admin', 'recruiter'].includes(role.code))
        .sort((a, b) => a.sort - b.sort),
    [roleDefinitions]
  )
  const corpTitleNameMap = useMemo(
    () => new Map(corpTitles.map((item) => [item.corporation_id, item.corporation_name])),
    [corpTitles]
  )

  const loadCatalogs = useCallback(async () => {
    try {
      const [roles, definitions, titles] = await Promise.all([
        unwrapContract(getAllEsiRoles(), 'fetch esi roles failed'),
        unwrapContract(listRoleDefinitions(), 'fetch role definitions failed'),
        unwrapContract(listCorpTitles(), 'fetch corp titles failed'),
      ])
      setEsiRoles(roles)
      setRoleDefinitions(definitions)
      setCorpTitles(titles ?? [])
    } catch {
      setError(t('autoRolePage.messages.loadBaseFailed'))
      setEsiRoles([])
      setRoleDefinitions([])
      setCorpTitles([])
    }
  }, [t])

  const loadMappings = useCallback(async () => {
    try {
      const [esi, title] = await Promise.all([
        unwrapContract(listEsiRoleMappings(), 'fetch esi role mappings failed'),
        unwrapContract(listEsiTitleMappings(), 'fetch esi title mappings failed'),
      ])
      setEsiRoleMappings(esi)
      setTitleMappings(title)
    } catch {
      setError(t('autoRolePage.messages.loadFailed'))
      setEsiRoleMappings([])
      setTitleMappings([])
    }
  }, [t])

  const loadAll = useCallback(async () => {
    setLoading(true)
    setError(null)
    await Promise.all([loadCatalogs(), loadMappings()])
    setLoading(false)
  }, [loadCatalogs, loadMappings])

  useEffect(() => {
    let active = true
    void (async () => {
      if (!active) {
        return
      }
      await loadAll()
    })()

    return () => {
      active = false
    }
  }, [loadAll])

  const reloadMappings = async () => {
    await loadMappings()
  }

  const createEsiRoleMapping = async () => {
    if (!esiRoleForm.esi_role || !esiRoleForm.role_code) {
      notifyError(t('autoRolePage.messages.validationFailed'))
      return
    }

    setEsiRoleSaving(true)
    try {
      await unwrapContract(
        createEsiRoleMappingRequest(esiRoleForm),
        'create esi role mapping failed'
      )
      notifySuccess(t('autoRolePage.messages.created'))
      setEsiRoleDialogOpen(false)
      setEsiRoleForm(defaultEsiRoleForm)
      await reloadMappings()
    } catch {
      notifyError(t('autoRolePage.messages.createFailed'))
    } finally {
      setEsiRoleSaving(false)
    }
  }

  const createTitleMapping = async () => {
    if (!titleForm.corporation_id || !titleForm.title_id || !titleForm.role_code) {
      notifyError(t('autoRolePage.messages.validationFailed'))
      return
    }

    setTitleSaving(true)
    try {
      await unwrapContract(
        createEsiTitleMapping({
          corporation_id: titleForm.corporation_id,
          title_id: titleForm.title_id,
          title_name: titleForm.title_name || undefined,
          role_code: titleForm.role_code,
        }),
        'create esi title mapping failed'
      )
      notifySuccess(t('autoRolePage.messages.created'))
      setTitleDialogOpen(false)
      setTitleForm(defaultTitleForm)
      await reloadMappings()
    } catch {
      notifyError(t('autoRolePage.messages.createFailed'))
    } finally {
      setTitleSaving(false)
    }
  }

  const deleteEsiRoleMapping = async (id: number, name: string) => {
    if (
      !(await confirmAction({
        title: t('adminActions.deleteRole'),
        message: `${name} (#${id})} · ${t('autoRolePage.deleteConfirm')}`,
        confirmText: t('adminActions.deleteRole'),
        cancelText: t('common.cancel'),
      }))
    ) {
      return
    }

    try {
      await unwrapContract(deleteAutoRoleEsiRoleMapping(id), 'delete esi role mapping failed')
      notifySuccess(t('autoRolePage.messages.deleted'))
      await reloadMappings()
    } catch {
      notifyError(t('autoRolePage.messages.deleteFailed'))
    }
  }

  const deleteTitleMapping = async (id: number, name: string) => {
    if (
      !(await confirmAction({
        title: t('adminActions.deleteTitle'),
        message: `${name} (#${id})} · ${t('autoRolePage.deleteConfirm')}`,
        confirmText: t('adminActions.deleteTitle'),
        cancelText: t('common.cancel'),
      }))
    ) {
      return
    }

    try {
      await unwrapContract(deleteAutoRoleEsiTitleMapping(id), 'delete esi title mapping failed')
      notifySuccess(t('autoRolePage.messages.deleted'))
      await reloadMappings()
    } catch {
      notifyError(t('autoRolePage.messages.deleteFailed'))
    }
  }

  const triggerSync = async () => {
    setSyncing(true)
    try {
      await unwrapContract(triggerAutoRoleSync(), 'trigger auto role sync failed')
      notifySuccess(t('autoRolePage.messages.syncTriggered'))
    } catch {
      notifyError(t('autoRolePage.messages.syncFailed'))
    } finally {
      setSyncing(false)
    }
  }

  return (
    <section className="space-y-4">
      <div className="rounded-lg border bg-card p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <h1 className="text-xl font-semibold">{t('autoRolePage.title')}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{t('autoRolePage.description')}</p>
          </div>
          <Button
            variant="outline"
            type="button"
            onClick={() => void triggerSync()}
            isDisabled={syncing}
          >
            {syncing ? t('autoRolePage.messages.syncing') : t('autoRolePage.triggerSync')}
          </Button>
        </div>
      </div>

      {error ? (
        <Alert variant="destructive" className="text-sm">
          {error}
        </Alert>
      ) : null}
      {loading ? (
        <p className="text-sm text-muted-foreground">{t('autoRolePage.messages.loading')}</p>
      ) : null}

      <Tabs
        selectedKey={activeTab}
        onSelectionChange={(key) => setActiveTab(key as typeof activeTab)}
        className="min-w-0 gap-4"
      >
        <TabsList
          variant="line"
          aria-label={t('autoRolePage.title')}
          className="max-w-full flex-wrap justify-start group-data-horizontal/tabs:h-auto"
        >
          <TabsTrigger id="esi-role">{t('autoRolePage.tabs.esiRole')}</TabsTrigger>
          <TabsTrigger id="title">{t('autoRolePage.tabs.title')}</TabsTrigger>
        </TabsList>
        <TabsContent key={activeTab} id={activeTab} className="min-w-0 space-y-4">
          {activeTab === 'esi-role' ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-muted-foreground">
                  {t('autoRolePage.descriptions.esiRole')}
                </p>
                <Button type="button" onClick={() => setEsiRoleDialogOpen(true)}>
                  {t('autoRolePage.addMapping')}
                </Button>
              </div>

              <div className="overflow-hidden rounded-lg border bg-card">
                <div className="overflow-x-auto">
                  <Table className="min-w-full text-sm">
                    <TableHeader>
                      <TableRow className="border-b bg-muted/40 text-left">
                        <TableHead className="px-3 py-2">#</TableHead>
                        <TableHead className="px-3 py-2">
                          {t('autoRolePage.columns.esiRole')}
                        </TableHead>
                        <TableHead className="px-3 py-2">
                          {t('autoRolePage.columns.mappedRole')}
                        </TableHead>
                        <TableHead className="px-3 py-2">{t('common.createdAt')}</TableHead>
                        <TableHead className="px-3 py-2">{t('common.operation')}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {esiRoleMappings.map((row, index) => (
                        <TableRow key={row.id} className="border-b align-top">
                          <TableCell className="px-3 py-2">{index + 1}</TableCell>
                          <TableCell className="px-3 py-2">
                            <Badge className="bg-warning/10 text-warning">{row.esi_role}</Badge>
                          </TableCell>
                          <TableCell className="px-3 py-2">
                            <Badge className={getRoleTone(row.role_code)}>
                              {row.role_name || row.role_code}
                            </Badge>
                            <span className="ml-2 text-xs text-muted-foreground">
                              {row.role_code}
                            </span>
                          </TableCell>
                          <TableCell className="px-3 py-2">
                            {formatDateTime(row.created_at)}
                          </TableCell>
                          <TableCell className="px-3 py-2">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => void deleteEsiRoleMapping(row.id, row.esi_role)}
                            >
                              {t('common.delete')}
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>
            </div>
          ) : null}

          {activeTab === 'title' ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-muted-foreground">
                  {t('autoRolePage.descriptions.title')}
                </p>
                <Button type="button" onClick={() => setTitleDialogOpen(true)}>
                  {t('autoRolePage.addMapping')}
                </Button>
              </div>

              <div className="overflow-hidden rounded-lg border bg-card">
                <div className="overflow-x-auto">
                  <Table className="min-w-full text-sm">
                    <TableHeader>
                      <TableRow className="border-b bg-muted/40 text-left">
                        <TableHead className="px-3 py-2">#</TableHead>
                        <TableHead className="px-3 py-2">
                          {t('autoRolePage.columns.corporationId')}
                        </TableHead>
                        <TableHead className="px-3 py-2">
                          {t('autoRolePage.columns.titleId')}
                        </TableHead>
                        <TableHead className="px-3 py-2">
                          {t('autoRolePage.columns.titleName')}
                        </TableHead>
                        <TableHead className="px-3 py-2">
                          {t('autoRolePage.columns.mappedRole')}
                        </TableHead>
                        <TableHead className="px-3 py-2">{t('common.createdAt')}</TableHead>
                        <TableHead className="px-3 py-2">{t('common.operation')}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {titleMappings.map((row, index) => (
                        <TableRow key={row.id} className="border-b align-top">
                          <TableCell className="px-3 py-2">{index + 1}</TableCell>
                          <TableCell className="px-3 py-2">
                            {corpTitleNameMap.get(row.corporation_id) || row.corporation_id}
                          </TableCell>
                          <TableCell className="px-3 py-2">{row.title_id}</TableCell>
                          <TableCell className="px-3 py-2">
                            {row.title_name ||
                              t('autoRolePage.titleFallback', { id: row.title_id })}
                          </TableCell>
                          <TableCell className="px-3 py-2">
                            <Badge className={getRoleTone(row.role_code)}>
                              {row.role_name || row.role_code}
                            </Badge>
                            <span className="ml-2 text-xs text-muted-foreground">
                              {row.role_code}
                            </span>
                          </TableCell>
                          <TableCell className="px-3 py-2">
                            {formatDateTime(row.created_at)}
                          </TableCell>
                          <TableCell className="px-3 py-2">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                void deleteTitleMapping(
                                  row.id,
                                  row.title_name ||
                                    t('autoRolePage.titleFallback', { id: row.title_id })
                                )
                              }
                            >
                              {t('common.delete')}
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>
            </div>
          ) : null}
        </TabsContent>
      </Tabs>

      <FormDialog
        open={esiRoleDialogOpen}
        title={t('autoRolePage.createEsiRoleTitle')}
        onClose={() => setEsiRoleDialogOpen(false)}
        closeLabel={t('common.close')}
        widthClass="w-full sm:max-w-lg"
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setEsiRoleDialogOpen(false)}
              isDisabled={esiRoleSaving}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              onClick={() => void createEsiRoleMapping()}
              isDisabled={esiRoleSaving}
            >
              {esiRoleSaving ? t('autoRolePage.messages.saving') : t('common.confirm')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <label className="space-y-2">
            <span className="text-sm text-muted-foreground">
              {t('autoRolePage.fields.esiRole')}
            </span>
            <Select
              selectedKey={String(esiRoleForm.esi_role ?? '')}
              onSelectionChange={(key) =>
                ((value) => setEsiRoleForm((current) => ({ ...current, esi_role: value })))(
                  String(key)
                )
              }
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem id="">{t('autoRolePage.placeholders.esiRole')}</SelectItem>
                {esiRoles.map((role) => (
                  <SelectItem key={role} id={String(role ?? '')}>
                    {role}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <label className="space-y-2">
            <span className="text-sm text-muted-foreground">
              {t('autoRolePage.fields.systemRole')}
            </span>
            <Select
              selectedKey={String(esiRoleForm.role_code ?? '')}
              onSelectionChange={(key) =>
                ((value) => setEsiRoleForm((current) => ({ ...current, role_code: value })))(
                  String(key)
                )
              }
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem id="">{t('autoRolePage.placeholders.systemRole')}</SelectItem>
                {systemRoles.map((role) => (
                  <SelectItem key={role.code} id={String(role.code ?? '')}>
                    {role.name} ({role.code})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
        </div>
      </FormDialog>

      <FormDialog
        open={titleDialogOpen}
        title={t('autoRolePage.createTitleTitle')}
        onClose={() => setTitleDialogOpen(false)}
        closeLabel={t('common.close')}
        widthClass="w-full sm:max-w-xl"
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setTitleDialogOpen(false)}
              isDisabled={titleSaving}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              onClick={() => void createTitleMapping()}
              isDisabled={titleSaving}
            >
              {titleSaving ? t('autoRolePage.messages.saving') : t('common.confirm')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <label className="space-y-2">
            <span className="text-sm text-muted-foreground">{t('autoRolePage.fields.title')}</span>
            <Select
              selectedKey={String(titleForm.title_key ?? '')}
              onSelectionChange={(key) =>
                ((value) => {
                  const selected = corpTitles.find(
                    (item) => `${item.corporation_id}_${item.title_id}` === value
                  )
                  if (!selected) {
                    setTitleForm(defaultTitleForm)
                    return
                  }

                  setTitleForm({
                    title_key: value,
                    corporation_id: selected.corporation_id,
                    title_id: selected.title_id,
                    title_name: selected.title_name,
                    role_code: titleForm.role_code,
                  })
                })(String(key))
              }
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem id="">{t('autoRolePage.placeholders.title')}</SelectItem>
                {corpTitles.map((item) => (
                  <SelectItem
                    key={`${item.corporation_id}_${item.title_id}`}
                    id={`${item.corporation_id}_${item.title_id}`}
                  >
                    {item.title_name || t('autoRolePage.titleFallback', { id: item.title_id })} -{' '}
                    {item.corporation_name ||
                      t('autoRolePage.corpFallback', { id: item.corporation_id })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <label className="space-y-2">
            <span className="text-sm text-muted-foreground">
              {t('autoRolePage.fields.systemRole')}
            </span>
            <Select
              selectedKey={String(titleForm.role_code ?? '')}
              onSelectionChange={(key) =>
                ((value) => setTitleForm((current) => ({ ...current, role_code: value })))(
                  String(key)
                )
              }
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem id="">{t('autoRolePage.placeholders.systemRole')}</SelectItem>
                {systemRoles.map((role) => (
                  <SelectItem key={role.code} id={String(role.code ?? '')}>
                    {role.name} ({role.code})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
        </div>
      </FormDialog>
    </section>
  )
}

function getRoleTone(roleCode: string) {
  switch (roleCode) {
    case 'super_admin':
      return 'bg-destructive/10 text-destructive'
    case 'admin':
      return 'bg-warning/10 text-warning'
    case 'senior_fc':
    case 'fc':
      return 'bg-info/10 text-info'
    case 'captain':
      return 'bg-primary/10 text-primary'
    case 'mentor':
    case 'welfare':
      return 'bg-success/10 text-success-foreground'
    case 'srp':
    case 'shop_order_manage':
      return 'bg-success/10 text-success-foreground'
    default:
      return 'bg-muted text-muted-foreground'
  }
}
