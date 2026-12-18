import { PageHeader, FilterActions } from '@/components/ui/page-layout'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  createCorporationDebt,
  createCorporationRepayment,
  getCorporationDebt,
  getCorporationLedgerSummary,
  listCorporationDebts,
  listSystemUsers,
  reverseCorporationDebt,
  reverseCorporationRepayment,
  type CorporationDebt,
  type CorporationDebtDetail,
  type CorporationDebtPage,
  type CorporationLedgerRecord,
  type CorporationLedgerSummary,
  type SystemUserListItem,
} from '@/api/generated/client'
import { unwrapContract } from '@/api/response'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { DEFAULT_LEDGER_PAGE_SIZE, DataTable, type ColumnDef } from '@/components/ui/data-table'
import { Dialog, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useI18n } from '@/i18n'
import { formatIskPlain } from '@/lib/isk'
import { formatTime } from '@/lib/format'
import { notifySuccess } from '@/feedback'

type FormMode = 'debt' | 'repayment' | 'reverseDebt' | 'reverseRepayment'
interface EntryForm {
  mode: FormMode
  id: number
  user: number
  amount: string
  reason: string
  date: string
  requestId: string
}
const errorKey = (error: unknown) =>
  error instanceof Error && error.message.startsWith('corporationLedger.errors.')
    ? error.message
    : 'corporationLedger.errors.failed'
function today() {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function SystemCorporationLedgerPage() {
  const { t } = useI18n()
  const [params, setParams] = useSearchParams()
  const user = Math.max(0, Number(params.get('user')) || 0)
  const page = Math.max(1, Number(params.get('page')) || 1)
  const [revision, setRevision] = useState(0)
  const request = useMemo(() => ({ user, page, revision }), [user, page, revision])
  const [result, setResult] = useState<{
    request: typeof request
    summary?: CorporationLedgerSummary
    debts?: CorporationDebtPage
    error?: string
  }>()
  const [selectedId, setSelectedId] = useState<number>()
  const [detailPage, setDetailPage] = useState(1)
  const detailRequest = useMemo(
    () => ({ id: selectedId, page: detailPage, revision }),
    [selectedId, detailPage, revision]
  )
  const [detailResult, setDetailResult] = useState<{
    request: typeof detailRequest
    data?: CorporationDebtDetail
    error?: string
  }>()
  const [form, setForm] = useState<EntryForm>()
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const [formError, setFormError] = useState('')
  const [keyword, setKeyword] = useState('')
  const [users, setUsers] = useState<SystemUserListItem[]>([])
  const [usersLoading, setUsersLoading] = useState(false)
  const [usersError, setUsersError] = useState('')
  const loading = result?.request !== request
  const detailLoading = detailResult?.request !== detailRequest
  const detail = detailLoading ? undefined : detailResult?.data
  useEffect(() => {
    let active = true
    void Promise.all([
      unwrapContract(getCorporationLedgerSummary()),
      unwrapContract(
        listCorporationDebts({
          page,
          page_size: DEFAULT_LEDGER_PAGE_SIZE,
          user_id: user || undefined,
        })
      ),
    ])
      .then(([summary, debts]) => {
        if (active) setResult({ request, summary, debts })
      })
      .catch((error: unknown) => {
        if (active) setResult({ request, error: errorKey(error) })
      })
    return () => {
      active = false
    }
  }, [request, page, user])
  useEffect(() => {
    if (!selectedId) return
    let active = true
    void unwrapContract(
      getCorporationDebt(selectedId, { page: detailPage, page_size: DEFAULT_LEDGER_PAGE_SIZE })
    )
      .then((data) => {
        if (active) setDetailResult({ request: detailRequest, data })
      })
      .catch((error: unknown) => {
        if (active) setDetailResult({ request: detailRequest, error: errorKey(error) })
      })
    return () => {
      active = false
    }
  }, [detailRequest, selectedId, detailPage])
  const choosingUser = form?.mode === 'debt'
  useEffect(() => {
    if (!choosingUser) return
    let active = true
    const timer = window.setTimeout(() => {
      setUsersLoading(true)
      setUsersError('')
      void unwrapContract(listSystemUsers({ keyword, current: 1, size: 50 }))
        .then((data) => {
          if (active) setUsers(data.list)
        })
        .catch(() => {
          if (active) {
            setUsers([])
            setUsersError('corporationLedger.errors.users')
          }
        })
        .finally(() => {
          if (active) setUsersLoading(false)
        })
    }, 200)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [choosingUser, keyword])
  function open(mode: FormMode, id = 0) {
    setForm({
      mode,
      id,
      user: 0,
      amount: '',
      reason: '',
      date: today(),
      requestId: crypto.randomUUID(),
    })
    setKeyword('')
    setFormError('')
  }
  function selectDebt(debt: CorporationDebt) {
    setSelectedId(debt.id)
    setDetailPage(1)
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!form || savingRef.current) return
    savingRef.current = true
    setSaving(true)
    setFormError('')
    try {
      const body = {
        amount: Number(form.amount),
        reason: form.reason,
        business_date: form.date,
        request_id: form.requestId,
      }
      if (form.mode === 'debt')
        await unwrapContract(createCorporationDebt({ ...body, user_id: form.user }))
      else if (form.mode === 'repayment')
        await unwrapContract(createCorporationRepayment(form.id, body))
      else if (form.mode === 'reverseDebt')
        await unwrapContract(reverseCorporationDebt(form.id, { reason: form.reason }))
      else await unwrapContract(reverseCorporationRepayment(form.id, { reason: form.reason }))
      setForm(undefined)
      setRevision((value) => value + 1)
      notifySuccess(t('corporationLedger.saved'))
    } catch (error) {
      setFormError(errorKey(error))
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }
  const name = (value: string, id: number) => value || `#${id}`
  const status = (row: CorporationLedgerRecord) =>
    row.reversed_at ? t('corporationLedger.reversed') : t('corporationLedger.active')
  const historyColumns: ColumnDef<CorporationLedgerRecord>[] = [
    { accessorKey: 'business_date', header: t('corporationLedger.date') },
    {
      accessorKey: 'amount',
      header: t('corporationLedger.amount'),
      cell: ({ row }) => formatIskPlain(row.original.amount),
    },
    {
      accessorKey: 'reason',
      header: t('corporationLedger.reason'),
      cell: ({ row }) => (
        <span className="whitespace-pre-wrap break-words">{row.original.reason}</span>
      ),
    },
    {
      accessorKey: 'operator_name',
      header: t('corporationLedger.operator'),
      cell: ({ row }) => (
        <span title={formatTime(row.original.created_at)}>
          {name(row.original.operator_name, row.original.operator_id)}
        </span>
      ),
    },
    {
      id: 'status',
      header: t('corporationLedger.status'),
      cell: ({ row }) => (
        <div className="max-w-64 whitespace-pre-wrap break-words">
          <span>{status(row.original)}</span>
          {row.original.reversed_at && (
            <p className="text-xs text-muted-foreground">
              {row.original.reversal_reason} ·{' '}
              {name(row.original.reversed_by_name, row.original.reversed_by)} ·{' '}
              {formatTime(row.original.reversed_at)}
            </p>
          )}
        </div>
      ),
    },
    {
      id: 'actions',
      header: t('corporationLedger.actions'),
      cell: ({ row }) =>
        !row.original.reversed_at && (
          <Button
            size="sm"
            variant="ghost"
            isDisabled={saving}
            onClick={() => open('reverseRepayment', row.original.id)}
          >
            {t('corporationLedger.reverse')}
          </Button>
        ),
    },
  ]
  const debtColumns: ColumnDef<CorporationDebt>[] = [
    { accessorKey: 'business_date', header: t('corporationLedger.date') },
    {
      accessorKey: 'manager_name',
      header: t('corporationLedger.manager'),
      cell: ({ row }) => name(row.original.manager_name, row.original.user_id),
    },
    ...(['amount', 'repaid', 'outstanding'] as const).map(
      (key): ColumnDef<CorporationDebt> => ({
        accessorKey: key,
        header: t(`corporationLedger.${key}`),
        cell: ({ row }) => formatIskPlain(row.original[key]),
      })
    ),
    {
      accessorKey: 'reason',
      header: t('corporationLedger.reason'),
      cell: ({ row }) => (
        <span className="whitespace-pre-wrap break-words">{row.original.reason}</span>
      ),
    },
    {
      id: 'status',
      header: t('corporationLedger.status'),
      cell: ({ row }) => status(row.original),
    },
    {
      id: 'actions',
      header: t('corporationLedger.actions'),
      cell: ({ row }) => (
        <Button size="sm" variant="outline" onClick={() => selectDebt(row.original)}>
          {t('corporationLedger.details')}
        </Button>
      ),
    },
  ]
  const managerColumns: ColumnDef<CorporationLedgerSummary['managers'][number]>[] = [
    {
      accessorKey: 'manager_name',
      header: t('corporationLedger.manager'),
      cell: ({ row }) => (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setParams({ user: String(row.original.user_id) })}
        >
          {name(row.original.manager_name, row.original.user_id)}
        </Button>
      ),
    },
    ...(['debt', 'repaid', 'outstanding'] as const).map(
      (key): ColumnDef<CorporationLedgerSummary['managers'][number]> => ({
        accessorKey: key,
        header: t(`corporationLedger.${key}`),
        cell: ({ row }) => formatIskPlain(row.original[key]),
      })
    ),
  ]
  const pagination = (current: number, total: number, change: (value: number) => void) => ({
    page: current,
    pageSize: DEFAULT_LEDGER_PAGE_SIZE,
    total,
    onPageChange: change,
    onPageSizeChange: () => change(1),
    previousLabel: t('corporationLedger.previous'),
    nextLabel: t('corporationLedger.next'),
    pageSizeLabel: t('corporationLedger.pageSize'),
  })
  const tableLabels = {
    loadingText: t('corporationLedger.loading'),
    emptyText: t('corporationLedger.empty'),
  }
  const reversing = form?.mode === 'reverseDebt' || form?.mode === 'reverseRepayment'
  return (
    <section className="min-w-0 space-y-4">
      <PageHeader
        title={t('corporationLedger.title')}
        description={t('corporationLedger.description')}
        actions={
          <FilterActions className="gap-2">
            <Button
              variant="outline"
              isDisabled={loading || saving}
              onClick={() => setRevision((v) => v + 1)}
            >
              {t('corporationLedger.refresh')}
            </Button>
            <Button onClick={() => open('debt')} isDisabled={saving}>
              {t('corporationLedger.newDebt')}
            </Button>
          </FilterActions>
        }
      />
      {result?.error && (
        <p role="alert" className="text-destructive">
          {t(result.error)}
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        {(['debt', 'repaid', 'outstanding'] as const).map((key) => (
          <Card key={key}>
            <CardContent className="p-4">
              <p className="text-sm text-muted-foreground">
                {t(`corporationLedger.global${key[0].toUpperCase() + key.slice(1)}`)}
              </p>
              <p className="mt-2 break-all text-xl font-semibold tabular-nums">
                {loading ? '—' : result?.summary ? formatIskPlain(result.summary.totals[key]) : '—'}{' '}
                <span className="text-xs font-normal">{t('corporationLedger.currency')}</span>
              </p>
            </CardContent>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader>
          <CardTitle>{t('corporationLedger.managers')}</CardTitle>
        </CardHeader>
        <CardContent>
          <DataTable
            ariaLabel={t('corporationLedger.managers')}
            {...tableLabels}
            variant="ledger"
            columns={managerColumns}
            data={result?.summary?.managers ?? []}
            loading={loading}
            getRowId={(row) => String(row.user_id)}
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle>{t('corporationLedger.debts')}</CardTitle>
          <Select
            aria-label={t('corporationLedger.filter')}
            selectedKey={String(user)}
            onSelectionChange={(key) => setParams(key && key !== '0' ? { user: String(key) } : {})}
          >
            <SelectTrigger className="w-52">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem id="0">{t('corporationLedger.allManagers')}</SelectItem>
              {(result?.summary?.managers ?? []).map((row) => (
                <SelectItem key={row.user_id} id={String(row.user_id)}>
                  {name(row.manager_name, row.user_id)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </CardHeader>
        <CardContent>
          <DataTable
            ariaLabel={t('corporationLedger.debts')}
            onClearFilters={user ? () => setParams({}) : undefined}
            {...tableLabels}
            variant="ledger"
            columns={debtColumns}
            data={result?.debts?.list ?? []}
            loading={loading}
            getRowId={(row) => String(row.id)}
            pagination={pagination(page, result?.debts?.total ?? 0, (value) =>
              setParams({ ...(user ? { user: String(user) } : {}), page: String(value) })
            )}
          />
        </CardContent>
      </Card>
      <Dialog
        isOpen={!!selectedId && !form}
        onOpenChange={(value) => {
          if (!value) setSelectedId(undefined)
        }}
        className="sm:max-w-6xl"
      >
        <DialogHeader>
          <DialogTitle>{t('corporationLedger.details')}</DialogTitle>
        </DialogHeader>
        {detailLoading ? (
          <p role="status">{t('corporationLedger.loading')}</p>
        ) : detailResult?.error ? (
          <div role="alert" className="space-y-2 text-destructive">
            <p>{t(detailResult.error)}</p>
            <Button variant="outline" onPress={() => setRevision((value) => value + 1)}>
              {t('common.retry')}
            </Button>
          </div>
        ) : (
          detail && (
            <>
              <p className="whitespace-pre-wrap break-words">
                {name(detail.debt.manager_name, detail.debt.user_id)} · {detail.debt.reason}
              </p>
              <p>
                {t('corporationLedger.operator')}:{' '}
                {name(detail.debt.operator_name, detail.debt.operator_id)} ·{' '}
                {formatTime(detail.debt.created_at)}
              </p>
              <p>
                {t('corporationLedger.outstanding')}: {formatIskPlain(detail.debt.outstanding)}{' '}
                {t('corporationLedger.currency')}
              </p>
              {detail.debt.reversed_at ? (
                <p className="text-destructive">
                  {t('corporationLedger.reversed')}: {detail.debt.reversal_reason} ·{' '}
                  {name(detail.debt.reversed_by_name, detail.debt.reversed_by)} ·{' '}
                  {formatTime(detail.debt.reversed_at)}
                </p>
              ) : (
                <FilterActions className="gap-2">
                  <Button
                    isDisabled={detail.debt.outstanding <= 0 || saving}
                    onClick={() => open('repayment', detail.debt.id)}
                  >
                    {t('corporationLedger.repay')}
                  </Button>
                  <Button
                    variant="outline"
                    isDisabled={detail.debt.repaid > 0 || saving}
                    onClick={() => open('reverseDebt', detail.debt.id)}
                  >
                    {t('corporationLedger.reverse')}
                  </Button>
                </FilterActions>
              )}
              <h3 className="font-medium">{t('corporationLedger.repayments')}</h3>
              <DataTable
                ariaLabel={t('corporationLedger.repayments')}
                {...tableLabels}
                variant="ledger"
                columns={historyColumns}
                data={detail.list}
                getRowId={(row) => String(row.id)}
                pagination={pagination(detailPage, detail.total, setDetailPage)}
              />
            </>
          )
        )}
      </Dialog>
      <Dialog
        isOpen={!!form}
        isDismissable={!saving}
        showCloseButton={!saving}
        onOpenChange={(value) => {
          if (!value && !saving) setForm(undefined)
        }}
        className="sm:max-w-lg"
      >
        <DialogHeader>
          <DialogTitle>
            {t(
              reversing
                ? 'corporationLedger.reverse'
                : form?.mode === 'debt'
                  ? 'corporationLedger.newDebt'
                  : 'corporationLedger.repay'
            )}
          </DialogTitle>
        </DialogHeader>
        {form && (
          <form onSubmit={(event) => void submit(event)} className="space-y-4">
            <fieldset disabled={saving} className="space-y-4">
              {form.mode === 'debt' && (
                <div className="space-y-2">
                  <label className="block text-sm">
                    {t('corporationLedger.searchManager')}
                    <Input value={keyword} onChange={(event) => setKeyword(event.target.value)} />
                  </label>
                  {usersError && (
                    <p role="alert" className="text-destructive">
                      {t(usersError)}
                    </p>
                  )}
                  <Select
                    aria-label={t('corporationLedger.manager')}
                    placeholder={t(
                      usersLoading ? 'corporationLedger.loading' : 'corporationLedger.chooseManager'
                    )}
                    selectedKey={form.user ? String(form.user) : null}
                    onSelectionChange={(key) => setForm({ ...form, user: Number(key) })}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {users.map((item) => (
                        <SelectItem
                          key={item.id}
                          id={String(item.id)}
                        >{`${item.nickname || item.characters.find((character) => character.character_id === item.primary_character_id)?.character_name || `#${item.id}`} (#${item.id})`}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    {t('corporationLedger.searchHint')}
                  </p>
                </div>
              )}
              {!reversing && (
                <>
                  <label className="block space-y-1 text-sm">
                    <span>{t('corporationLedger.amount')}</span>
                    <Input
                      type="number"
                      min="0.01"
                      max="1000000000000"
                      step="0.01"
                      required
                      value={form.amount}
                      onChange={(event) => setForm({ ...form, amount: event.target.value })}
                    />
                  </label>
                  <label className="block space-y-1 text-sm">
                    <span>{t('corporationLedger.date')}</span>
                    <Input
                      type="date"
                      required
                      value={form.date}
                      onChange={(event) => setForm({ ...form, date: event.target.value })}
                    />
                  </label>
                </>
              )}
              <label className="block space-y-1 text-sm">
                <span>
                  {t(reversing ? 'corporationLedger.reversalReason' : 'corporationLedger.reason')}
                </span>
                <Textarea
                  required
                  maxLength={500}
                  value={form.reason}
                  onChange={(event) => setForm({ ...form, reason: event.target.value })}
                />
              </label>
              {reversing && (
                <p className="text-sm text-muted-foreground">
                  {t('corporationLedger.reversalHint')}
                </p>
              )}
              {formError && (
                <p role="alert" className="text-destructive">
                  {t(formError)}
                </p>
              )}
              <FilterActions className="justify-end gap-2">
                <Button variant="outline" type="button" onClick={() => setForm(undefined)}>
                  {t('corporationLedger.cancel')}
                </Button>
                <Button type="submit" isDisabled={saving || (form.mode === 'debt' && !form.user)}>
                  {t(saving ? 'corporationLedger.saving' : 'corporationLedger.save')}
                </Button>
              </FilterActions>
            </fieldset>
          </form>
        )}
      </Dialog>
    </section>
  )
}
