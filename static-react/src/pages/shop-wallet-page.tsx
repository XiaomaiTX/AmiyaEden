import { Badge } from '@/components/ui/badge'
import { walletReason } from '@/lib/wallet-reason'
import { DataTable, DEFAULT_LEDGER_PAGE_SIZE } from '@/components/ui/data-table'
import { useCallback, useEffect, useRef, useState } from 'react'
import { getMyShopWallet, listMyShopWalletTransactions } from '@/api/generated/client'
import { unwrapContract } from '@/api/response'
import { Button } from '@/components/ui/button'
import { useI18n } from '@/i18n'
import type {
  ShopWallet as Wallet,
  ShopWalletTransaction as WalletTransaction,
} from '@/api/generated/client'
import {
  formatCoin,
  formatDateTime,
  formatSignedCoin,
  getErrorMessage,
  refTypeVariant,
} from './shop-page-utils'

function refTypeLabel(t: ReturnType<typeof useI18n>['t'], value: string) {
  const key = `walletAdmin.refTypes.${value}`
  const translated = t(key)
  return translated === key ? value : translated
}

export function ShopWalletPage() {
  const { t } = useI18n()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [wallet, setWallet] = useState<Wallet | null>(null)
  const [transactions, setTransactions] = useState<WalletTransaction[]>([])
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_LEDGER_PAGE_SIZE)
  const [total, setTotal] = useState(0)
  const [refreshSeed, setRefreshSeed] = useState(0)

  const request = useRef(0)

  const loadData = useCallback(async () => {
    const current = ++request.current
    setLoading(true)
    setError(null)
    try {
      const [walletResponse, transactionResponse] = await Promise.all([
        unwrapContract(getMyShopWallet(), 'fetch shop wallet failed'),
        unwrapContract(
          listMyShopWalletTransactions({ current: page, size: pageSize }),
          'fetch shop wallet transactions failed'
        ),
      ])
      if (current !== request.current) return
      setWallet(walletResponse)
      setTransactions(transactionResponse.list ?? [])
      setTotal(transactionResponse.total ?? 0)
    } catch (caughtError) {
      if (current !== request.current) return
      setError(getErrorMessage(caughtError, t('shopWallet.loadFailed')))
      setWallet(null)
      setTransactions([])
      setTotal(0)
    } finally {
      if (current === request.current) setLoading(false)
    }
  }, [page, pageSize, t])

  useEffect(() => {
    const generation = request
    const timer = window.setTimeout(() => {
      void loadData()
    }, 0)
    return () => {
      window.clearTimeout(timer)
      generation.current++
    }
  }, [loadData, refreshSeed])

  return (
    <section className="space-y-4">
      <div className="rounded-lg border bg-card p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-xl font-semibold">{t('shopWallet.title')}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{t('shopWallet.subtitle')}</p>
          </div>
          <Button
            type="button"
            variant="outline"
            isDisabled={loading}
            onClick={() => setRefreshSeed((current) => current + 1)}
          >
            {t('common.refresh')}
          </Button>
        </div>
      </div>

      <div className="rounded-lg border bg-card p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-sm text-muted-foreground">{t('shop.myBalance')}</p>
            <p
              className={`mt-1 text-3xl font-semibold ${wallet && wallet.balance < 0 ? 'text-destructive' : 'text-success'}`}
            >
              {wallet ? `${formatCoin(wallet.balance)} ${t('shop.currency')}` : '-'}
            </p>
            {wallet?.updated_at ? (
              <p className="mt-1 text-xs text-muted-foreground">
                {t('common.updatedAt')}: {formatDateTime(wallet.updated_at)}
              </p>
            ) : null}
          </div>
        </div>
      </div>

      <h2 className="font-medium">{t('shopWallet.transactionsTitle')}</h2>
      <DataTable
        variant="ledger"
        ariaLabel={t('shopWallet.transactionsTitle')}
        data={transactions}
        getRowId={(row) => String(row.id)}
        loading={loading}
        error={error}
        loadingText={t('shopWallet.loading')}
        emptyText={t('shopWallet.empty')}
        onRetry={loadData}
        columns={[
          {
            accessorKey: 'created_at',
            header: t('shopWallet.columns.createdAt'),
            cell: ({ row }) => formatDateTime(row.original.created_at),
          },
          {
            accessorKey: 'ref_type',
            header: t('shopWallet.columns.refType'),
            cell: ({ row }) => (
              <Badge variant={refTypeVariant(row.original.ref_type)}>
                {refTypeLabel(t, row.original.ref_type)}
              </Badge>
            ),
          },
          {
            accessorKey: 'amount',
            header: () => <div className="text-right">{t('shopWallet.columns.amount')}</div>,
            cell: ({ row }) => (
              <div
                className={`text-right font-medium tabular-nums ${row.original.amount >= 0 ? 'text-success' : 'text-destructive'}`}
              >
                {formatSignedCoin(row.original.amount)} {t('shop.currency')}
              </div>
            ),
          },
          {
            accessorKey: 'balance_after',
            header: () => <div className="text-right">{t('shopWallet.columns.balanceAfter')}</div>,
            cell: ({ row }) => (
              <div className="text-right tabular-nums">
                {formatCoin(row.original.balance_after)} {t('shop.currency')}
              </div>
            ),
          },
          {
            id: 'reason',
            header: t('shopWallet.columns.reason'),
            cell: ({ row }) => walletReason(row.original, t),
          },
          {
            id: 'operator',
            header: t('shopWallet.columns.operator'),
            cell: ({ row }) => row.original.operator_name || row.original.operator_id || '-',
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
    </section>
  )
}
