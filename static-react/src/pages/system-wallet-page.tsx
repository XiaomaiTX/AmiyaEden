import { DataTable, DEFAULT_LEDGER_PAGE_SIZE } from '@/components/ui/data-table'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { walletReason } from '@/lib/wallet-reason'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { MultiSelect } from '@/components/ui/multi-select'
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from '@/components/ui/table'
import { useCallback, useEffect, useState } from 'react'
import {
  adminAdjustSystemWallet,
  adminGetSystemWalletAnalytics,
  adminListSystemWalletTransactions,
  adminListSystemWalletLogs,
  adminListSystemWallets,
} from '@/api/generated/client'
import { unwrapContract } from '@/api/response'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useCorpCapability } from '@/hooks/use-corp-capability'
import { useI18n } from '@/i18n'
import type {
  SystemWalletAnalyticsInput,
  SystemWalletListItem,
  SystemWalletAnalytics,
  SystemWalletLog,
  ShopWalletTransaction,
} from '@/api/generated/client'
import { FormDialog } from '@/components/ui/form-dialog'
import { formatCoin, formatDateTime, formatSignedCoin, getErrorMessage } from './shop-page-utils'

type WalletTab = 'wallets' | 'transactions' | 'logs' | 'analysis'
type AdjustAction = 'add' | 'deduct' | 'set'

type AdjustFormState = {
  targetUid: number | ''
  action: AdjustAction
  amount: number
  reason: string
}

const defaultAdjustForm: AdjustFormState = {
  targetUid: '',
  action: 'add',
  amount: 0,
  reason: '',
}

function refTypeLabel(t: ReturnType<typeof useI18n>['t'], value: string) {
  const key = `walletAdmin.refTypes.${value}`
  const translated = t(key)
  return translated === key ? value : translated
}

function refTypeTone(value: string) {
  switch (value) {
    case 'pap_reward':
    case 'pap_fc_salary':
    case 'welfare_payout':
      return 'bg-success/10 text-success-foreground'
    case 'admin_adjust':
    case 'shop_refund':
      return 'bg-warning/10 text-warning'
    case 'admin_award':
    case 'srp_payout':
    case 'captain_refund':
    case 'newbro_captain_reward':
    case 'mentor_reward':
      return 'bg-info/10 text-info'
    default:
      return 'bg-muted text-muted-foreground'
  }
}

function adjustActionTone(action: AdjustAction) {
  switch (action) {
    case 'add':
      return 'bg-success/10 text-success-foreground'
    case 'deduct':
      return 'bg-destructive/10 text-destructive'
    default:
      return 'bg-warning/10 text-warning'
  }
}

export function SystemWalletPage() {
  const { t } = useI18n()
  const { hasCapability } = useCorpCapability()
  // Adjusting wallet balance requires `system.wallet.adjust`; the route
  // enforces only `system.wallet.read`, so the confirm button must gate.
  const canAdjust = hasCapability('system.wallet.adjust')
  const [activeTab, setActiveTab] = useState<WalletTab>('wallets')
  const [refreshSeed, setRefreshSeed] = useState(0)
  const [transactionsUserId, setTransactionsUserId] = useState<number | ''>('')
  const [adjustOpen, setAdjustOpen] = useState(false)
  const [adjustSaving, setAdjustSaving] = useState(false)
  const [adjustForm, setAdjustForm] = useState<AdjustFormState>(defaultAdjustForm)
  const [error, setError] = useState<string | null>(null)

  const openAdjustDialog = (userId: number, action: AdjustAction) => {
    setAdjustForm({
      targetUid: userId,
      action,
      amount: 0,
      reason: '',
    })
    setAdjustOpen(true)
  }

  const submitAdjust = async () => {
    if (!adjustForm.targetUid) {
      setError(t('walletAdmin.validation.targetUserId'))
      return
    }
    if (!adjustForm.reason.trim()) {
      setError(t('walletAdmin.validation.reason'))
      return
    }

    setAdjustSaving(true)
    setError(null)
    try {
      await unwrapContract(
        adminAdjustSystemWallet({
          target_uid: Number(adjustForm.targetUid),
          action: adjustForm.action,
          amount: adjustForm.amount,
          reason: adjustForm.reason.trim(),
        }),
        'adjust wallet failed'
      )
      setAdjustOpen(false)
      setRefreshSeed((current) => current + 1)
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, t('walletAdmin.messages.actionFailed')))
    } finally {
      setAdjustSaving(false)
    }
  }

  return (
    <section className="space-y-4">
      <div className="rounded-lg border bg-card p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h1 className="text-xl font-semibold">{t('walletAdmin.title')}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{t('walletAdmin.subtitle')}</p>
          </div>
        </div>
      </div>

      <Tabs
        selectedKey={activeTab}
        onSelectionChange={(key) => setActiveTab(key as typeof activeTab)}
        className="min-w-0 gap-4"
      >
        <TabsList
          variant="line"
          aria-label={t('walletAdmin.title')}
          className="max-w-full flex-wrap justify-start group-data-horizontal/tabs:h-auto"
        >
          <TabsTrigger id="wallets">{t('walletAdmin.tabs.wallets')}</TabsTrigger>
          <TabsTrigger id="transactions">{t('walletAdmin.tabs.transactions')}</TabsTrigger>
          <TabsTrigger id="logs">{t('walletAdmin.tabs.logs')}</TabsTrigger>
          <TabsTrigger id="analysis">{t('walletAdmin.tabs.analysis')}</TabsTrigger>
        </TabsList>
        <TabsContent key={activeTab} id={activeTab} className="min-w-0 space-y-4">
          {error ? <p className="text-sm text-destructive">{error}</p> : null}

          {activeTab === 'wallets' ? (
            <WalletListPanel
              t={t}
              refreshSeed={refreshSeed}
              onAdjust={openAdjustDialog}
              onViewTransactions={(userId) => {
                setTransactionsUserId(userId)
                setActiveTab('transactions')
              }}
            />
          ) : null}
          {activeTab === 'transactions' ? (
            <WalletTransactionsPanel
              t={t}
              initialUserId={transactionsUserId}
              refreshSeed={refreshSeed}
            />
          ) : null}
          {activeTab === 'logs' ? <WalletLogsPanel t={t} refreshSeed={refreshSeed} /> : null}
          {activeTab === 'analysis' ? (
            <WalletAnalysisPanel t={t} refreshSeed={refreshSeed} />
          ) : null}
        </TabsContent>
      </Tabs>

      <FormDialog
        open={adjustOpen}
        title={t('walletAdmin.adjustTitle')}
        onClose={() => setAdjustOpen(false)}
        closeLabel={t('common.close')}
        widthClass="w-full sm:max-w-xl"
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setAdjustOpen(false)}
              isDisabled={adjustSaving}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              onClick={() => void submitAdjust()}
              isDisabled={adjustSaving || !canAdjust}
            >
              {adjustSaving ? t('walletAdmin.messages.saving') : t('common.confirm')}
            </Button>
          </>
        }
      >
        <div className="grid gap-4 md:grid-cols-2">
          <label className="space-y-2">
            <span className="text-sm text-muted-foreground">
              {t('walletAdmin.fields.targetUserId')}
            </span>
            <Input
              type="number"
              min={1}
              value={String(adjustForm.targetUid)}
              onChange={(event) =>
                setAdjustForm((current) => ({ ...current, targetUid: Number(event.target.value) }))
              }
            />
          </label>
          <label className="space-y-2">
            <span className="text-sm text-muted-foreground">{t('walletAdmin.fields.action')}</span>
            <Select
              selectedKey={String(adjustForm.action ?? '')}
              onSelectionChange={(key) =>
                ((value) =>
                  setAdjustForm((current) => ({ ...current, action: value as AdjustAction })))(
                  String(key)
                )
              }
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem id="add">{t('walletAdmin.actions.add')}</SelectItem>
                <SelectItem id="deduct">{t('walletAdmin.actions.deduct')}</SelectItem>
                <SelectItem id="set">{t('walletAdmin.actions.set')}</SelectItem>
              </SelectContent>
            </Select>
          </label>
          <label className="space-y-2">
            <span className="text-sm text-muted-foreground">{t('walletAdmin.fields.amount')}</span>
            <Input
              type="number"
              min={0}
              step="0.01"
              value={String(adjustForm.amount)}
              onChange={(event) =>
                setAdjustForm((current) => ({ ...current, amount: Number(event.target.value) }))
              }
            />
          </label>
          <label className="space-y-2 md:col-span-2">
            <span className="text-sm text-muted-foreground">{t('walletAdmin.fields.reason')}</span>
            <Textarea
              className="min-h-24"
              value={adjustForm.reason}
              onChange={(event) =>
                setAdjustForm((current) => ({ ...current, reason: event.target.value }))
              }
              placeholder={t('walletAdmin.placeholders.reason')}
            />
          </label>
        </div>
      </FormDialog>
    </section>
  )
}

function WalletListPanel({
  t,
  refreshSeed,
  onAdjust,
  onViewTransactions,
}: {
  t: ReturnType<typeof useI18n>['t']
  refreshSeed: number
  onAdjust: (userId: number, action: AdjustAction) => void
  onViewTransactions: (userId: number) => void
}) {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [users, setUsers] = useState<SystemWalletListItem[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [userKeyword, setUserKeyword] = useState('')
  const [searchState, setSearchState] = useState('')

  const loadData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const response = await unwrapContract(
        adminListSystemWallets({
          current: page,
          size: pageSize,
          user_keyword: searchState.trim() || undefined,
        }),
        'list wallet failed'
      )
      setUsers(response.list ?? [])
      setTotal(response.total ?? 0)
      setPage(response.page ?? page)
      setPageSize(response.pageSize ?? pageSize)
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, t('walletAdmin.loadFailed')))
      setUsers([])
      setTotal(0)
    } finally {
      setLoading(false)
    }
  }, [page, pageSize, searchState, t])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadData()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [loadData, refreshSeed])

  const clearFilters = () => {
    setUserKeyword('')
    setSearchState('')
    setPage(1)
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border bg-card p-4">
        <div className="flex flex-wrap items-center gap-3">
          <Input
            className="w-60"
            value={userKeyword}
            onChange={(event) => setUserKeyword(event.target.value)}
            placeholder={t('walletAdmin.placeholders.userKeywordFilter')}
          />
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setSearchState(userKeyword)
              setPage(1)
            }}
          >
            {t('common.search')}
          </Button>
          <Button type="button" variant="outline" onClick={clearFilters}>
            {t('common.reset')}
          </Button>
        </div>
      </div>

      <DataTable
        ariaLabel={t('walletAdmin.tabs.wallets')}
        data={users}
        getRowId={(row) => String(row.id)}
        loading={loading}
        error={error}
        loadingText={t('walletAdmin.loading')}
        emptyText={t('common.empty')}
        onRetry={loadData}
        onClearFilters={searchState ? clearFilters : undefined}
        columns={[
          { id: 'index', header: '#', cell: ({ row }) => (page - 1) * pageSize + row.index + 1 },
          {
            id: 'userId',
            header: t('walletAdmin.transactions.userId'),
            cell: ({ row: { original: wallet } }) => wallet.user_id,
          },
          {
            id: 'characterName',
            header: t('walletAdmin.transactions.characterName'),
            cell: ({ row: { original: wallet } }) => wallet.character_name || '-',
          },
          {
            id: 'balance',
            header: () => <div className="text-right">{t('walletAdmin.wallets.balance')}</div>,
            cell: ({ row: { original: wallet } }) => (
              <div className="font-medium text-right tabular-nums">
                <span className={wallet.balance >= 0 ? 'text-success' : 'text-destructive'}>
                  {formatCoin(wallet.balance)}
                </span>
              </div>
            ),
          },
          {
            id: 'updatedAt',
            header: t('common.updatedAt'),
            cell: ({ row: { original: wallet } }) => formatDateTime(wallet.updated_at),
          },
          {
            id: 'operation',
            header: t('common.operation'),
            cell: ({ row: { original: wallet } }) => (
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => onAdjust(wallet.user_id, 'add')}
                >
                  {t('walletAdmin.actions.add')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => onAdjust(wallet.user_id, 'deduct')}
                >
                  {t('walletAdmin.actions.deduct')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => onViewTransactions(wallet.user_id)}
                >
                  {t('walletAdmin.actions.transactions')}
                </Button>
              </div>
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
  )
}

function WalletTransactionsPanel({
  t,
  initialUserId,
  refreshSeed,
}: {
  t: ReturnType<typeof useI18n>['t']
  initialUserId: number | ''
  refreshSeed: number
}) {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [rows, setRows] = useState<ShopWalletTransaction[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_LEDGER_PAGE_SIZE)
  const [userId, setUserId] = useState<number | ''>(initialUserId)
  const [userKeyword, setUserKeyword] = useState('')
  const [refType, setRefType] = useState('')
  const [searchState, setSearchState] = useState({
    userId: initialUserId,
    userKeyword: '',
    refType: '',
  })

  const loadData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const response = await unwrapContract(
        adminListSystemWalletTransactions({
          current: page,
          size: pageSize,
          user_id: searchState.userId === '' ? undefined : searchState.userId,
          user_keyword: searchState.userKeyword.trim() || undefined,
          ref_type: searchState.refType || undefined,
        }),
        'list wallet transactions failed'
      )
      setRows(response.list ?? [])
      setTotal(response.total ?? 0)
      setPage(response.page ?? page)
      setPageSize(response.pageSize ?? pageSize)
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, t('walletAdmin.loadFailed')))
      setRows([])
      setTotal(0)
    } finally {
      setLoading(false)
    }
  }, [page, pageSize, searchState, t])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadData()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [loadData, refreshSeed])

  const clearFilters = () => {
    setUserKeyword('')
    setUserId('')
    setRefType('')
    setSearchState({ userId: '', userKeyword: '', refType: '' })
    setPage(1)
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border bg-card p-4">
        <div className="flex flex-wrap items-center gap-3">
          <Input
            className="w-60"
            value={userKeyword}
            onChange={(event) => setUserKeyword(event.target.value)}
            placeholder={t('walletAdmin.placeholders.userKeywordFilter')}
          />
          <Input
            className="w-40"
            type="number"
            value={String(userId)}
            onChange={(event) => setUserId(event.target.value ? Number(event.target.value) : '')}
            placeholder={t('walletAdmin.placeholders.targetUserId')}
          />
          <Select
            aria-label={t('walletAdmin.placeholders.refType')}
            selectedKey={String(refType ?? '')}
            onSelectionChange={(key) => ((value) => setRefType(value))(String(key))}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem id="">{t('walletAdmin.placeholders.refType')}</SelectItem>
              {[
                'pap_reward',
                'pap_fc_salary',
                'admin_adjust',
                'admin_award',
                'manual',
                'srp_payout',
                'welfare_payout',
                'shop_purchase',
                'shop_refund',
                'newbro_captain_reward',
                'captain_refund',
                'mentor_reward',
                'welfare_delivery_salary',
                'shop_delivery_salary',
                'srp_payout_salary',
                'recruitment_invitation_salary',
              ].map((value) => (
                <SelectItem key={value} id={String(value ?? '')}>
                  {refTypeLabel(t, value)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setPage(1)
              setSearchState({
                userId,
                userKeyword,
                refType,
              })
            }}
          >
            {t('common.search')}
          </Button>
          <Button type="button" variant="outline" onClick={clearFilters}>
            {t('common.reset')}
          </Button>
        </div>
      </div>

      <DataTable
        variant="ledger"
        ariaLabel={t('walletAdmin.tabs.transactions')}
        data={rows}
        getRowId={(row) => String(row.id)}
        loading={loading}
        error={error}
        loadingText={t('walletAdmin.loading')}
        emptyText={t('common.empty')}
        onRetry={loadData}
        onClearFilters={
          Object.values(searchState).some((value) => value !== '') ? clearFilters : undefined
        }
        columns={[
          { id: 'index', header: '#', cell: ({ row }) => (page - 1) * pageSize + row.index + 1 },
          {
            id: 'userId',
            header: t('walletAdmin.transactions.userId'),
            cell: ({ row: { original: row } }) => row.user_id,
          },
          {
            id: 'characterName',
            header: t('walletAdmin.transactions.characterName'),
            cell: ({ row: { original: row } }) => row.character_name || '-',
          },
          {
            id: 'amount',
            header: () => <div className="text-right">{t('walletAdmin.transactions.amount')}</div>,
            cell: ({ row: { original: row } }) => (
              <div className="font-medium text-right tabular-nums">
                <span className={row.amount >= 0 ? 'text-success' : 'text-destructive'}>
                  {formatSignedCoin(row.amount)}
                </span>
              </div>
            ),
          },
          {
            id: 'balanceAfter',
            header: () => (
              <div className="text-right">{t('walletAdmin.transactions.balanceAfter')}</div>
            ),
            cell: ({ row: { original: row } }) => (
              <div className="text-right tabular-nums">{formatCoin(row.balance_after)}</div>
            ),
          },
          {
            id: 'reason',
            header: t('common.reason'),
            cell: ({ row: { original: row } }) => walletReason(row, t),
          },
          {
            id: 'type',
            header: t('common.type'),
            cell: ({ row: { original: row } }) => (
              <Badge className={refTypeTone(row.ref_type)}>{refTypeLabel(t, row.ref_type)}</Badge>
            ),
          },
          {
            id: 'operator',
            header: t('walletAdmin.transactions.operator'),
            cell: ({ row: { original: row } }) => (
              <>
                {row.operator_name ||
                  (row.operator_id === 0 ? t('walletAdmin.actions.system') : `#${row.operator_id}`)}
              </>
            ),
          },
          {
            id: 'createdAt',
            header: t('common.createdAt'),
            cell: ({ row: { original: row } }) => formatDateTime(row.created_at),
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
  )
}

function WalletLogsPanel({
  t,
  refreshSeed,
}: {
  t: ReturnType<typeof useI18n>['t']
  refreshSeed: number
}) {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [rows, setRows] = useState<SystemWalletLog[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_LEDGER_PAGE_SIZE)
  const [operatorId, setOperatorId] = useState('')
  const [targetUid, setTargetUid] = useState('')
  const [action, setAction] = useState('')
  const [searchState, setSearchState] = useState({ operatorId: '', targetUid: '', action: '' })

  const loadData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const response = await unwrapContract(
        adminListSystemWalletLogs({
          current: page,
          size: pageSize,
          operator_id: searchState.operatorId === '' ? undefined : Number(searchState.operatorId),
          target_uid: searchState.targetUid === '' ? undefined : Number(searchState.targetUid),
          action: searchState.action || undefined,
        }),
        'list wallet logs failed'
      )
      setRows(response.list ?? [])
      setTotal(response.total ?? 0)
      setPage(response.page ?? page)
      setPageSize(response.pageSize ?? pageSize)
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, t('walletAdmin.loadFailed')))
      setRows([])
      setTotal(0)
    } finally {
      setLoading(false)
    }
  }, [page, pageSize, searchState, t])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadData()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [loadData, refreshSeed])

  const clearFilters = () => {
    setOperatorId('')
    setTargetUid('')
    setAction('')
    setSearchState({ operatorId: '', targetUid: '', action: '' })
    setPage(1)
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border bg-card p-4">
        <div className="flex flex-wrap items-center gap-3">
          <Input
            className="w-40"
            type="number"
            value={operatorId}
            onChange={(event) => setOperatorId(event.target.value)}
            placeholder={t('walletAdmin.placeholders.operatorId')}
          />
          <Input
            className="w-40"
            type="number"
            value={targetUid}
            onChange={(event) => setTargetUid(event.target.value)}
            placeholder={t('walletAdmin.placeholders.targetUserId')}
          />
          <Select
            selectedKey={String(action ?? '')}
            onSelectionChange={(key) => ((value) => setAction(value))(String(key))}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem id="">{t('walletAdmin.placeholders.action')}</SelectItem>
              <SelectItem id="add">{t('walletAdmin.actions.add')}</SelectItem>
              <SelectItem id="deduct">{t('walletAdmin.actions.deduct')}</SelectItem>
              <SelectItem id="set">{t('walletAdmin.actions.set')}</SelectItem>
            </SelectContent>
          </Select>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setPage(1)
              setSearchState({
                operatorId,
                targetUid,
                action,
              })
            }}
          >
            {t('common.search')}
          </Button>
          <Button type="button" variant="outline" onClick={clearFilters}>
            {t('common.reset')}
          </Button>
        </div>
      </div>

      <DataTable
        variant="ledger"
        ariaLabel={t('walletAdmin.tabs.logs')}
        data={rows}
        getRowId={(row) => String(row.id)}
        loading={loading}
        error={error}
        loadingText={t('walletAdmin.loading')}
        emptyText={t('common.empty')}
        onRetry={loadData}
        onClearFilters={
          Object.values(searchState).some((value) => value !== '') ? clearFilters : undefined
        }
        columns={[
          { id: 'index', header: '#', cell: ({ row }) => (page - 1) * pageSize + row.index + 1 },
          {
            id: 'targetUser',
            header: t('walletAdmin.logs.targetUser'),
            cell: ({ row: { original: row } }) => row.target_uid,
          },
          {
            id: 'characterName',
            header: t('walletAdmin.transactions.characterName'),
            cell: ({ row: { original: row } }) => row.target_character_name || '-',
          },
          {
            id: 'operator',
            header: t('walletAdmin.logs.operator'),
            cell: ({ row: { original: row } }) => row.operator_character_name || row.operator_id,
          },
          {
            id: 'type',
            header: t('common.type'),
            cell: ({ row: { original: row } }) => (
              <Badge className={adjustActionTone(row.action)}>
                {t(`walletAdmin.actions.${row.action}`)}
              </Badge>
            ),
          },
          {
            id: 'amount',
            header: () => <div className="text-right">{t('common.amount')}</div>,
            cell: ({ row: { original: row } }) => (
              <div className="text-right tabular-nums">{formatCoin(row.amount)}</div>
            ),
          },
          {
            id: 'before',
            header: () => <div className="text-right">{t('walletAdmin.logs.before')}</div>,
            cell: ({ row: { original: row } }) => (
              <div className="text-right tabular-nums">{formatCoin(row.before)}</div>
            ),
          },
          {
            id: 'after',
            header: () => <div className="text-right">{t('walletAdmin.logs.after')}</div>,
            cell: ({ row: { original: row } }) => (
              <div className="text-right tabular-nums">{formatCoin(row.after)}</div>
            ),
          },
          {
            id: 'reason',
            header: t('common.reason'),
            cell: ({ row: { original: row } }) => walletReason(row, t),
          },
          {
            id: 'createdAt',
            header: t('common.createdAt'),
            cell: ({ row: { original: row } }) => formatDateTime(row.created_at),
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
  )
}

function WalletAnalysisPanel({
  t,
  refreshSeed,
}: {
  t: ReturnType<typeof useI18n>['t']
  refreshSeed: number
}) {
  const [dateRange, setDateRange] = useState<[string, string]>(() => {
    const end = new Date().toISOString().slice(0, 10)
    const start = new Date(Date.now() - 29 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
    return [start, end]
  })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [analytics, setAnalytics] = useState<SystemWalletAnalytics | null>(null)
  const [refTypes, setRefTypes] = useState<string[]>([])
  const [userKeyword, setUserKeyword] = useState('')
  const [searchState, setSearchState] = useState<SystemWalletAnalyticsInput>({
    start_date: dateRange[0],
    end_date: dateRange[1],
    ref_types: [],
    user_keyword: '',
    top_n: 10,
  })

  const refTypeOptions = [
    'pap_reward',
    'pap_fc_salary',
    'admin_adjust',
    'admin_award',
    'manual',
    'srp_payout',
    'welfare_payout',
    'shop_purchase',
    'shop_refund',
    'newbro_captain_reward',
    'captain_refund',
    'mentor_reward',
    'recruit_link_reward',
    'welfare_delivery_salary',
    'shop_delivery_salary',
    'srp_payout_salary',
    'recruitment_invitation_salary',
  ]

  const loadData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setAnalytics(
        await unwrapContract(
          adminGetSystemWalletAnalytics({
            start_date: searchState.start_date,
            end_date: searchState.end_date,
            ref_types: searchState.ref_types,
            user_keyword: searchState.user_keyword || undefined,
            top_n: searchState.top_n,
          }),
          'get wallet analytics failed'
        )
      )
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, t('walletAdmin.analysis.loadFailed')))
      setAnalytics(null)
    } finally {
      setLoading(false)
    }
  }, [searchState, t])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadData()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [loadData, refreshSeed])

  const summaryCards = [
    {
      key: 'wallet_count',
      label: t('walletAdmin.analysis.walletCount'),
      value: analytics?.summary.wallet_count ?? 0,
    },
    {
      key: 'active_wallet_count',
      label: t('walletAdmin.analysis.activeWalletCount'),
      value: analytics?.summary.active_wallet_count ?? 0,
    },
    {
      key: 'total_balance',
      label: t('walletAdmin.analysis.totalBalance'),
      value: formatCoin(analytics?.summary.total_balance ?? 0),
    },
    {
      key: 'income_total',
      label: t('walletAdmin.analysis.incomeTotal'),
      value: formatCoin(analytics?.summary.income_total ?? 0),
    },
    {
      key: 'expense_total',
      label: t('walletAdmin.analysis.expenseTotal'),
      value: formatCoin(analytics?.summary.expense_total ?? 0),
    },
    {
      key: 'net_flow',
      label: t('walletAdmin.analysis.netFlow'),
      value: formatCoin(analytics?.summary.net_flow ?? 0),
    },
  ]

  return (
    <div className="space-y-4">
      <div className="rounded-lg border bg-card p-4">
        <div className="flex flex-wrap items-center gap-3">
          <Input
            type="date"
            value={dateRange[0]}
            onChange={(event) => setDateRange((current) => [event.target.value, current[1]])}
          />
          <Input
            type="date"
            value={dateRange[1]}
            onChange={(event) => setDateRange((current) => [current[0], event.target.value])}
          />
          <MultiSelect
            className="min-w-48"
            placeholder={t('walletAdmin.placeholders.refType')}
            value={refTypes}
            onValueChange={setRefTypes}
            options={refTypeOptions.map((value) => ({ value, label: refTypeLabel(t, value) }))}
          />
          <Input
            className="w-60"
            value={userKeyword}
            onChange={(event) => setUserKeyword(event.target.value)}
            placeholder={t('walletAdmin.analysis.userKeyword')}
          />
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setSearchState({
                start_date: dateRange[0],
                end_date: dateRange[1],
                ref_types: refTypes,
                user_keyword: userKeyword,
                top_n: 10,
              })
            }}
          >
            {t('common.search')}
          </Button>
        </div>
      </div>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {loading ? <p className="text-sm text-muted-foreground">{t('walletAdmin.loading')}</p> : null}

      <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-6">
        {summaryCards.map((card) => (
          <div key={card.key} className="rounded-lg border bg-card p-4">
            <div className="text-sm text-muted-foreground">{card.label}</div>
            <div className="mt-2 text-xl font-semibold">{card.value}</div>
          </div>
        ))}
      </div>

      {analytics ? (
        <div className="space-y-4">
          <SimpleTableCard
            title={t('walletAdmin.analysis.dailyTrend')}
            rows={analytics.daily_series}
            columns={[
              ['date', t('common.createdAt')],
              ['income', t('walletAdmin.analysis.incomeTotal')],
              ['expense', t('walletAdmin.analysis.expenseTotal')],
              ['net_flow', t('walletAdmin.analysis.netFlow')],
            ]}
          />
          <div className="grid gap-4 xl:grid-cols-2">
            <SimpleTableCard
              title={t('walletAdmin.analysis.topInflowUsers')}
              rows={analytics.top_inflow_users}
              columns={[
                ['user_id', t('walletAdmin.transactions.userId')],
                ['character_name', t('walletAdmin.transactions.characterName')],
                ['amount', t('walletAdmin.analysis.amount')],
              ]}
            />
            <SimpleTableCard
              title={t('walletAdmin.analysis.topOutflowUsers')}
              rows={analytics.top_outflow_users}
              columns={[
                ['user_id', t('walletAdmin.transactions.userId')],
                ['character_name', t('walletAdmin.transactions.characterName')],
                ['amount', t('walletAdmin.analysis.amount')],
              ]}
            />
          </div>
          <div className="grid gap-4 xl:grid-cols-3">
            <SimpleTableCard
              title={t('walletAdmin.analysis.largeTransactions')}
              rows={analytics.anomalies.large_transactions}
              columns={[
                ['user_id', t('walletAdmin.transactions.userId')],
                ['character_name', t('walletAdmin.transactions.characterName')],
                ['amount', t('walletAdmin.analysis.amount')],
                ['ref_type', t('common.type')],
              ]}
            />
            <SimpleTableCard
              title={t('walletAdmin.analysis.frequentAdjustments')}
              rows={analytics.anomalies.frequent_adjustments}
              columns={[
                ['target_uid', t('walletAdmin.logs.targetUser')],
                ['character_name', t('walletAdmin.transactions.characterName')],
                ['adjust_count', t('walletAdmin.analysis.adjustCount')],
                ['amount_total', t('walletAdmin.analysis.amountTotal')],
              ]}
            />
            <SimpleTableCard
              title={t('walletAdmin.analysis.operatorConcentration')}
              rows={analytics.anomalies.operator_concentration}
              columns={[
                ['operator_id', t('walletAdmin.logs.operator')],
                ['operator_name', t('walletAdmin.analysis.operatorName')],
                ['count', t('walletAdmin.analysis.adjustCount')],
                ['ratio', t('walletAdmin.analysis.ratio')],
              ]}
            />
          </div>
        </div>
      ) : null}
    </div>
  )
}

function SimpleTableCard<T extends object>({
  title,
  rows,
  columns,
}: {
  title: string
  rows: T[]
  columns: Array<[string, string]>
}) {
  return (
    <div className="overflow-hidden rounded-lg border bg-card">
      <div className="border-b px-4 py-3 text-sm font-medium">{title}</div>
      <div className="overflow-x-auto">
        <Table className="min-w-full text-sm">
          <TableHeader>
            <TableRow className="border-b bg-muted/40 text-left">
              {columns.map((column) => (
                <TableHead key={column[1]} className="px-3 py-2">
                  {column[1]}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row, index) => (
              <TableRow key={index} className="border-b">
                {columns.map(([key]) => (
                  <TableCell key={key} className="px-3 py-2">
                    {(() => {
                      const value = (row as Record<string, unknown>)[key]
                      return value == null ? '-' : String(value)
                    })()}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
