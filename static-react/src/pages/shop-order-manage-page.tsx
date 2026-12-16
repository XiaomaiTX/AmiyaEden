import { DataTable, DEFAULT_LEDGER_PAGE_SIZE } from '@/components/ui/data-table'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  adminDeliverShopOrder,
  adminListShopOrders,
  adminRejectShopOrder,
} from '@/api/generated/client'
import { unwrapContract } from '@/api/response'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { usePermission } from '@/hooks/use-permission'
import { useI18n } from '@/i18n'
import { operationSalaryMessage } from '@/lib/operation-salary'
import type { ShopOrder as Order } from '@/api/generated/client'
import { FormDialog } from '@/components/ui/form-dialog'
import { formatCoin, formatDateTime, formatContact, getErrorMessage, orderStatusVariant } from './shop-page-utils'

type ActiveTab = 'orders' | 'history'

function orderStatusLabel(t: ReturnType<typeof useI18n>['t'], status: string) {
  const key = `shopAdmin.orders.status.${status}`
  const translated = t(key)
  return translated === key ? status : translated
}

export function ShopOrderManagePage() {
  const { t } = useI18n()
  const [activeTab, setActiveTab] = useState<ActiveTab>('orders')
  const [error, setError] = useState<string | null>(null)
  const [keyword, setKeyword] = useState('')
  const [currentRows, setCurrentRows] = useState<Order[]>([])
  const [total, setTotal] = useState(0)
  const [pages, setPages] = useState({ orders: 1, history: 1 })
  const page = pages[activeTab]
  const setPage = (value: number) => setPages((previous) => ({ ...previous, [activeTab]: value }))
  const [pageSize, setPageSize] = useState(DEFAULT_LEDGER_PAGE_SIZE)
  const [listError, setListError] = useState<string | null>(null)
  const changeKeyword = (value: string) => {
    setKeyword(value)
    setPages({ orders: 1, history: 1 })
  }
  const [loading, setLoading] = useState(true)
  const [reviewing, setReviewing] = useState(false)
  const [reviewDialogOpen, setReviewDialogOpen] = useState(false)
  const [reviewAction, setReviewAction] = useState<'deliver' | 'reject'>('deliver')
  const [reviewOrder, setReviewOrder] = useState<Order | null>(null)
  const [reviewRemark, setReviewRemark] = useState('')
  const sequence = useRef(0)

  const canApprove = usePermission('approve_order')

  const loadData = useCallback(async () => {
    const request = ++sequence.current
    setLoading(true)
    setListError(null)
    try {
      const response = await unwrapContract(
        adminListShopOrders({
          current: page,
          size: pageSize,
          keyword: keyword.trim() || undefined,
          statuses: activeTab === 'orders' ? ['requested'] : ['delivered', 'rejected'],
        }),
        'list shop orders failed'
      )
      if (request !== sequence.current) return
      setCurrentRows(response.list ?? [])
      setTotal(response.total ?? 0)
    } catch (caughtError) {
      if (request !== sequence.current) return
      setListError(getErrorMessage(caughtError, t('httpMsg.requestFailed')))
      setCurrentRows([])
      setTotal(0)
    } finally {
      if (request === sequence.current) setLoading(false)
    }
  }, [activeTab, keyword, page, pageSize, t])

  useEffect(() => {
    const generation = sequence
    const timer = window.setTimeout(() => void loadData(), 0)
    return () => {
      window.clearTimeout(timer)
      generation.current++
    }
  }, [loadData])

  const [reviewSalaryMessage, setReviewSalaryMessage] = useState('')
  const openReviewDialog = async (order: Order, action: 'deliver' | 'reject') => {
    if (reviewing) return
    setReviewing(true)
    try {
      setReviewSalaryMessage(
        action === 'deliver' ? await operationSalaryMessage('shop_delivery', 1, t) : ''
      )
    } catch (error) {
      setError(getErrorMessage(error, t('salaryManagement.loadFailed')))
      return
    } finally {
      setReviewing(false)
    }
    setReviewOrder(order)
    setReviewAction(action)
    setReviewRemark('')
    setReviewDialogOpen(true)
  }

  const submitReview = async () => {
    if (!reviewOrder) return

    setReviewing(true)
    setError(null)
    try {
      const payload = {
        order_id: reviewOrder.id,
        remark: reviewRemark.trim() || undefined,
      }

      if (reviewAction === 'deliver') {
        await unwrapContract(adminDeliverShopOrder(payload), 'deliver shop order failed')
      } else {
        await unwrapContract(adminRejectShopOrder(payload), 'reject shop order failed')
      }

      setReviewDialogOpen(false)
      await loadData()
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, t('shopAdmin.orders.messages.actionFailed')))
    } finally {
      setReviewing(false)
    }
  }

  return (
    <section className="space-y-4">
      <div className="rounded-lg border bg-card p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h1 className="text-xl font-semibold">{t('shopAdmin.tabs.orders')}</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {t('shopAdmin.tabs.ordersSubtitle')}
            </p>
          </div>
        </div>
      </div>

      <Tabs
        selectedKey={activeTab}
        onSelectionChange={(key) => {
          setLoading(true)
          setActiveTab(key as typeof activeTab)
        }}
        className="min-w-0 gap-4"
      >
        <TabsList
          variant="line"
          aria-label={t('shopAdmin.tabs.orders')}
          className="max-w-full flex-wrap justify-start group-data-horizontal/tabs:h-auto"
        >
          <TabsTrigger id="orders">{t('shopAdmin.tabs.orders')}</TabsTrigger>
          <TabsTrigger id="history">{t('shopAdmin.tabs.orderHistory')}</TabsTrigger>
        </TabsList>
        <TabsContent key={activeTab} id={activeTab} className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <label className="space-y-1">
              <span className="text-sm text-muted-foreground">
                {t('shopAdmin.orders.keywordPlaceholder')}
              </span>
              <Input value={keyword} onChange={(event) => changeKeyword(event.target.value)} />
            </label>
            <Button
              type="button"
              variant="outline"
              onClick={() => void loadData()}
              isDisabled={loading}
            >
              {t('common.refresh')}
            </Button>
          </div>
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <DataTable
            variant="ledger"
            ariaLabel={t(
              activeTab === 'orders' ? 'shopAdmin.tabs.orders' : 'shopAdmin.tabs.orderHistory'
            )}
            data={currentRows}
            getRowId={(row) => String(row.id)}
            loading={loading}
            error={listError}
            loadingText={t('common.loading')}
            emptyText={t('shopAdmin.orders.empty')}
            onRetry={loadData}
            onClearFilters={keyword ? () => changeKeyword('') : undefined}
            columns={[
              {
                id: 'orderNo',
                header: t('shopAdmin.orders.table.orderNo'),
                cell: ({ row: { original: order } }) => (
                  <div className="font-medium">{order.order_no}</div>
                ),
              },
              {
                id: 'mainCharacter',
                header: t('shopAdmin.orders.table.mainCharacter'),
                cell: ({ row: { original: order } }) => order.main_character_name,
              },
              {
                id: 'nickname',
                header: t('shopAdmin.orders.table.nickname'),
                cell: ({ row: { original: order } }) => order.nickname || '-',
              },
              {
                id: 'contact',
                header: t('shopAdmin.orders.table.contact'),
                cell: ({ row: { original: order } }) =>
                  formatContact(t, order.qq, order.discord_id),
              },
              {
                id: 'product',
                header: t('shopAdmin.orders.table.product'),
                cell: ({ row: { original: order } }) => order.product_name,
              },
              {
                id: 'quantity',
                header: t('shopAdmin.orders.table.quantity'),
                cell: ({ row: { original: order } }) => order.quantity,
              },
              {
                id: 'totalPrice',
                header: () => (
                  <div className="text-right">{t('shopAdmin.orders.table.totalPrice')}</div>
                ),
                cell: ({ row: { original: order } }) => (
                  <div className="font-medium text-destructive text-right tabular-nums">
                    {formatCoin(order.total_price)} {t('shop.currency')}
                  </div>
                ),
              },
              {
                id: 'status',
                header: t('shopAdmin.orders.table.status'),
                cell: ({ row: { original: order } }) => (
                  <Badge variant={orderStatusVariant(order.status)}>
                    {orderStatusLabel(t, order.status)}
                  </Badge>
                ),
              },
              {
                id: 'reviewerName',
                header: t('shopAdmin.orders.table.reviewerName'),
                cell: ({ row: { original: order } }) => order.reviewer_name || '-',
              },
              {
                id: 'userRemark',
                header: t('shopAdmin.orders.table.userRemark'),
                cell: ({ row: { original: order } }) => order.remark || '-',
              },
              {
                id: 'deliverRemark',
                header: t('shopAdmin.orders.fields.deliverRemark'),
                cell: ({ row: { original: order } }) => order.review_remark || '-',
              },
              {
                id: 'createdAt',
                header: t('shopAdmin.orders.table.createdAt'),
                cell: ({ row: { original: order } }) => formatDateTime(order.created_at),
              },
              {
                id: 'operation',
                header: t('common.operation'),
                cell: ({ row: { original: order } }) => (
                  <>
                    {activeTab === 'orders' ? (
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => openReviewDialog(order, 'deliver')}
                          isDisabled={!canApprove}
                        >
                          {t('shopAdmin.orders.deliverButton')}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => openReviewDialog(order, 'reject')}
                          isDisabled={!canApprove}
                        >
                          {t('shopAdmin.orders.rejectButton')}
                        </Button>
                      </div>
                    ) : (
                      <Badge variant={orderStatusVariant(order.status)}>
                        {orderStatusLabel(t, order.status)}
                      </Badge>
                    )}
                  </>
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
        </TabsContent>
      </Tabs>

      <FormDialog
        open={reviewDialogOpen}
        title={
          reviewAction === 'deliver'
            ? t('shopAdmin.orders.dialogDeliver')
            : t('shopAdmin.orders.dialogReject')
        }
        onClose={() => setReviewDialogOpen(false)}
        closeLabel={t('common.close')}
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setReviewDialogOpen(false)}
              isDisabled={reviewing}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              onClick={() => void submitReview()}
              isDisabled={reviewing || !reviewOrder}
            >
              {reviewAction === 'deliver'
                ? t('shopAdmin.orders.deliverConfirm')
                : t('shopAdmin.orders.rejectConfirm')}
            </Button>
          </>
        }
      >
        {reviewOrder ? (
          <div className="space-y-4 text-sm">
            {reviewAction === 'deliver' && (
              <p className="rounded-md bg-muted p-3">{reviewSalaryMessage}</p>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-2">
                <span className="text-muted-foreground">
                  {t('shopAdmin.orders.fields.orderNo')}
                </span>
                <Input value={reviewOrder.order_no} disabled />
              </label>
              <label className="space-y-2">
                <span className="text-muted-foreground">
                  {t('shopAdmin.orders.table.mainCharacter')}
                </span>
                <Input value={reviewOrder.main_character_name} disabled />
              </label>
            </div>
            <label className="space-y-2 block">
              <span className="text-muted-foreground">
                {t('shopAdmin.orders.fields.deliverRemark')}
              </span>
              <Textarea
                className="min-h-24"
                value={reviewRemark}
                placeholder={t('shopAdmin.orders.placeholders.deliverRemark')}
                onChange={(event) => setReviewRemark(event.target.value)}
              />
            </label>
          </div>
        ) : null}
      </FormDialog>
    </section>
  )
}
