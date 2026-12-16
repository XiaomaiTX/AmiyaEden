import { DataTable, DEFAULT_LEDGER_PAGE_SIZE } from '@/components/ui/data-table'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  buyShopProduct,
  listMyShopOrders,
  getMyShopWallet,
  listShopProducts,
} from '@/api/generated/client'
import { unwrapContract } from '@/api/response'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useCorpCapability } from '@/hooks/use-corp-capability'
import { useI18n } from '@/i18n'
import type {
  ShopOrder as Order,
  ShopProduct as Product,
  ShopWallet as Wallet,
} from '@/api/generated/client'
import { FormDialog } from '@/components/ui/form-dialog'
import { formatCoin, formatDateTime, getErrorMessage, getLimitPeriodLabel, orderStatusVariant, productStatusVariant } from './shop-page-utils'

type ActiveTab = 'products' | 'orders'

function orderStatusLabel(t: ReturnType<typeof useI18n>['t'], status: string) {
  const key = `shopAdmin.orders.status.${status}`
  const translated = t(key)
  return translated === key ? status : translated
}

export function ShopBrowsePage() {
  const { t } = useI18n()
  const { hasCapability } = useCorpCapability()
  // Creating an order requires `shop.order.create`; the route enforces only
  // `shop.order.read_self`, so the buy button must gate separately.
  const canCreateOrder = hasCapability('shop.order.create')
  const [activeTab, setActiveTab] = useState<ActiveTab>('products')
  const [error, setError] = useState<string | null>(null)
  const [wallet, setWallet] = useState<Wallet | null>(null)
  const [walletLoading, setWalletLoading] = useState(true)
  const [products, setProducts] = useState<Product[]>([])
  const [productLoading, setProductLoading] = useState(true)
  const [productPage, setProductPage] = useState(1)
  const [productPageSize, setProductPageSize] = useState(12)
  const [productTotal, setProductTotal] = useState(0)
  const [orders, setOrders] = useState<Order[]>([])
  const [orderLoading, setOrderLoading] = useState(false)
  const [orderPage, setOrderPage] = useState(1)
  const [orderPageSize, setOrderPageSize] = useState(DEFAULT_LEDGER_PAGE_SIZE)
  const [orderTotal, setOrderTotal] = useState(0)
  const [orderStatus, setOrderStatus] = useState('')
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null)
  const [buyQuantity, setBuyQuantity] = useState(1)
  const [buyRemark, setBuyRemark] = useState('')
  const [buyLoading, setBuyLoading] = useState(false)

  const buyMaxQty = useMemo(() => {
    if (!selectedProduct) return 1

    const stockLimit = selectedProduct.stock < 0 ? Number.POSITIVE_INFINITY : selectedProduct.stock
    const perUserLimit =
      selectedProduct.max_per_user > 0 ? selectedProduct.max_per_user : Number.POSITIVE_INFINITY
    const maxQty = Math.min(stockLimit, perUserLimit)
    return Number.isFinite(maxQty) ? Math.max(1, maxQty) : 999
  }, [selectedProduct])

  const loadWallet = useCallback(async () => {
    setWalletLoading(true)
    try {
      setWallet(await unwrapContract(getMyShopWallet(), 'fetch shop wallet failed'))
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, t('shopBrowse.loadWalletFailed')))
      setWallet(null)
    } finally {
      setWalletLoading(false)
    }
  }, [t])

  const loadProducts = useCallback(
    async (nextPage = productPage, nextPageSize = productPageSize) => {
      setProductLoading(true)
      setError(null)
      try {
        const response = await unwrapContract(
          listShopProducts({ current: nextPage, size: nextPageSize }),
          'fetch shop products failed'
        )
        setProducts(response.list ?? [])
        setProductTotal(response.total ?? 0)
        setProductPage(response.page ?? nextPage)
        setProductPageSize(response.pageSize ?? nextPageSize)
      } catch (caughtError) {
        setError(getErrorMessage(caughtError, t('shopBrowse.loadProductsFailed')))
        setProducts([])
        setProductTotal(0)
      } finally {
        setProductLoading(false)
      }
    },
    [productPage, productPageSize, t]
  )

  const [orderError, setOrderError] = useState<string | null>(null)
  const loadOrders = useCallback(
    async (nextPage = orderPage, nextPageSize = orderPageSize) => {
      setOrderLoading(true)
      setOrderError(null)
      try {
        const response = await unwrapContract(
          listMyShopOrders({
            current: nextPage,
            size: nextPageSize,
            status: orderStatus || undefined,
          }),
          'fetch shop orders failed'
        )
        setOrders(response.list ?? [])
        setOrderTotal(response.total ?? 0)
        setOrderPage(response.page ?? nextPage)
        setOrderPageSize(response.pageSize ?? nextPageSize)
      } catch (caughtError) {
        setOrderError(getErrorMessage(caughtError, t('shopBrowse.loadOrdersFailed')))
        setOrders([])
        setOrderTotal(0)
      } finally {
        setOrderLoading(false)
      }
    },
    [orderPage, orderPageSize, orderStatus, t]
  )

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadWallet()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [loadWallet])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadProducts(productPage, productPageSize)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [loadProducts, productPage, productPageSize])

  useEffect(() => {
    if (activeTab !== 'orders') {
      return
    }

    const timer = window.setTimeout(() => {
      void loadOrders(orderPage, orderPageSize)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [activeTab, loadOrders, orderPage, orderPageSize])

  const openBuyDialog = (product: Product) => {
    setSelectedProduct(product)
    setBuyQuantity(1)
    setBuyRemark('')
  }

  const closeBuyDialog = () => {
    setSelectedProduct(null)
  }

  const confirmBuy = async () => {
    if (!selectedProduct) return

    setBuyLoading(true)
    setError(null)
    try {
      await unwrapContract(
        buyShopProduct({
          product_id: selectedProduct.id,
          quantity: buyQuantity,
          remark: buyRemark.trim() || undefined,
        }),
        'buy product failed'
      )
      setSelectedProduct(null)
      await Promise.all([
        loadWallet(),
        loadProducts(productPage, productPageSize),
        activeTab === 'orders' ? loadOrders(orderPage, orderPageSize) : Promise.resolve(),
      ])
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, t('shopBrowse.purchaseFailed')))
    } finally {
      setBuyLoading(false)
    }
  }

  const pageCount = Math.max(1, Math.ceil(productTotal / productPageSize) || 1)

  return (
    <section className="space-y-4">
      <div className="rounded-lg border bg-card p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h1 className="text-xl font-semibold">{t('shopBrowse.title')}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{t('shopBrowse.subtitle')}</p>
          </div>
        </div>
      </div>

      <div className="rounded-lg border bg-card p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm text-muted-foreground">{t('shop.myBalance')}</p>
            <p className="mt-1 text-2xl font-semibold">
              {wallet ? `${formatCoin(wallet.balance)} ${t('shop.currency')}` : '-'}
            </p>
            {wallet?.updated_at ? (
              <p className="mt-1 text-xs text-muted-foreground">
                {t('common.updatedAt')}: {formatDateTime(wallet.updated_at)}
              </p>
            ) : null}
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => void loadWallet()}
            isDisabled={walletLoading}
          >
            {t('common.refresh')}
          </Button>
        </div>
      </div>

      <Tabs
        selectedKey={activeTab}
        onSelectionChange={(key) => setActiveTab(key as typeof activeTab)}
        className="min-w-0 gap-4"
      >
        <TabsList
          variant="line"
          aria-label={t('shopBrowse.title')}
          className="max-w-full flex-wrap justify-start group-data-horizontal/tabs:h-auto"
        >
          <TabsTrigger id="products">{t('shop.products')}</TabsTrigger>
          <TabsTrigger id="orders">{t('shop.myOrders')}</TabsTrigger>
        </TabsList>
        <TabsContent key={activeTab} id={activeTab} className="min-w-0 space-y-4">
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          {productLoading && activeTab === 'products' ? (
            <p className="text-sm text-muted-foreground">{t('shopBrowse.loadingProducts')}</p>
          ) : null}

          {activeTab === 'products' ? (
            <div className="space-y-4">
              <div className="rounded-lg border bg-card p-4">
                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void loadProducts()}
                    isDisabled={productLoading}
                  >
                    {t('common.refresh')}
                  </Button>
                  <span className="text-sm text-muted-foreground">
                    {t('shopBrowse.productCount', { count: productTotal })}
                  </span>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {products.map((item) => (
                  <article
                    key={item.id}
                    className="overflow-hidden rounded-lg border bg-card shadow-sm"
                  >
                    <div className="flex aspect-square items-center justify-center border-b bg-muted/30">
                      {item.image ? (
                        <img
                          alt={item.name}
                          className="h-full w-full object-contain p-4"
                          src={item.image}
                        />
                      ) : (
                        <div className="text-sm text-muted-foreground">{t('shop.products')}</div>
                      )}
                    </div>
                    <div className="space-y-3 p-4">
                      <div>
                        <h3 className="font-semibold">{item.name}</h3>
                        {item.description ? (
                          <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">
                            {item.description}
                          </p>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Badge variant={productStatusVariant(item.status)}>
                          {item.status === 1
                            ? t('shopManage.statusOnSale')
                            : t('shopManage.statusOffSale')}
                        </Badge>
                        {item.stock < 0 ? (
                          <Badge variant="muted">{t('shop.unlimitedStock')}</Badge>
                        ) : (
                          <Badge variant="muted">
                            {t('shop.stockRemaining', { n: item.stock })}
                          </Badge>
                        )}
                      </div>
                      <div className="space-y-1 text-sm">
                        <div className="font-semibold text-warning">
                          {formatCoin(item.price)} {t('shop.currency')}
                        </div>
                        {item.max_per_user > 0 ? (
                          <div className="text-muted-foreground">
                            {t('shop.limitPerUser', { n: item.max_per_user })}{' '}
                            {item.limit_period !== 'forever'
                              ? `(${getLimitPeriodLabel(t, item.limit_period)})`
                              : null}
                          </div>
                        ) : null}
                      </div>
                      <Button
                        type="button"
                        className="w-full"
                        isDisabled={item.stock === 0 || item.status !== 1 || !canCreateOrder}
                        onClick={() => openBuyDialog(item)}
                      >
                        {item.stock === 0 ? t('shop.soldOut') : t('shop.buy')}
                      </Button>
                    </div>
                  </article>
                ))}
              </div>

              {!productLoading && products.length === 0 ? (
                <p className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">
                  {t('shop.noProducts')}
                </p>
              ) : null}

              <div className="flex flex-wrap items-center gap-3 text-sm">
                <span>
                  {productPage}/{pageCount}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const next = Math.max(1, productPage - 1)
                    setProductPage(next)
                  }}
                  isDisabled={productPage <= 1}
                >
                  {t('welfareMy.pagination.prev')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const next = productPage + 1
                    setProductPage(next)
                  }}
                  isDisabled={
                    products.length < productPageSize ||
                    productPage * productPageSize >= productTotal
                  }
                >
                  {t('welfareMy.pagination.next')}
                </Button>
                <label className="flex items-center gap-2">
                  <span>{t('welfareMy.pageSize')}</span>
                  <Select
                    selectedKey={String(productPageSize ?? '')}
                    onSelectionChange={(key) =>
                      ((value) => {
                        const nextSize = Number(value)
                        setProductPageSize(nextSize)
                        setProductPage(1)
                      })(String(key))
                    }
                  >
                    <SelectTrigger className="h-8">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {[12, 24, 36, 48].map((size) => (
                        <SelectItem key={size} id={String(size ?? '')}>
                          {size}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </label>
              </div>
            </div>
          ) : null}

          {activeTab === 'orders' ? (
            <div className="space-y-4">
              <div className="rounded-lg border bg-card p-4">
                <div className="flex flex-wrap items-end gap-3">
                  <label className="space-y-1">
                    <span className="text-sm text-muted-foreground">{t('shop.allStatuses')}</span>
                    <Select
                      selectedKey={String(orderStatus ?? '')}
                      onSelectionChange={(key) =>
                        ((value) => {
                          setOrderStatus(value)
                          setOrderPage(1)
                        })(String(key))
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem id="">{t('shop.allStatuses')}</SelectItem>
                        <SelectItem id="requested">{orderStatusLabel(t, 'requested')}</SelectItem>
                        <SelectItem id="delivered">{orderStatusLabel(t, 'delivered')}</SelectItem>
                        <SelectItem id="rejected">{orderStatusLabel(t, 'rejected')}</SelectItem>
                      </SelectContent>
                    </Select>
                  </label>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void loadOrders()}
                    isDisabled={orderLoading}
                  >
                    {t('common.refresh')}
                  </Button>
                </div>
              </div>

              <DataTable
                variant="ledger"
                ariaLabel={t('shop.myOrders')}
                data={orders}
                getRowId={(row) => String(row.id)}
                loading={orderLoading}
                error={orderError}
                loadingText={t('shopBrowse.loadingOrders')}
                emptyText={t('shop.noOrders')}
                onRetry={() => void loadOrders()}
                onClearFilters={
                  orderStatus
                    ? () => {
                        setOrderStatus('')
                        setOrderPage(1)
                      }
                    : undefined
                }
                columns={[
                  {
                    id: 'orderNo',
                    header: t('shop.orderNo'),
                    cell: ({ row: { original: order } }) => (
                      <div className="font-medium">{order.order_no}</div>
                    ),
                  },
                  {
                    id: 'productName',
                    header: t('shop.productName'),
                    cell: ({ row: { original: order } }) => order.product_name,
                  },
                  {
                    id: 'quantity',
                    header: t('shop.quantity'),
                    cell: ({ row: { original: order } }) => order.quantity,
                  },
                  {
                    id: 'unitPrice',
                    header: () => <div className="text-right">{t('shop.unitPrice')}</div>,
                    cell: ({ row: { original: order } }) => (
                      <div className="text-right tabular-nums">
                        {formatCoin(order.unit_price)} {t('shop.currency')}
                      </div>
                    ),
                  },
                  {
                    id: 'totalPrice',
                    header: () => <div className="text-right">{t('shop.totalPrice')}</div>,
                    cell: ({ row: { original: order } }) => (
                      <div className="font-medium text-destructive text-right tabular-nums">
                        {formatCoin(order.total_price)} {t('shop.currency')}
                      </div>
                    ),
                  },
                  {
                    id: 'status',
                    header: t('shop.status'),
                    cell: ({ row: { original: order } }) => (
                      <Badge variant={orderStatusVariant(order.status)}>
                        {orderStatusLabel(t, order.status)}
                      </Badge>
                    ),
                  },
                  {
                    id: 'reviewerName',
                    header: t('shop.reviewerName'),
                    cell: ({ row: { original: order } }) => order.reviewer_name || '-',
                  },
                  {
                    id: 'submitterRemark',
                    header: t('shop.submitterRemark'),
                    cell: ({ row: { original: order } }) => order.remark || '-',
                  },
                  {
                    id: 'reviewRemark',
                    header: t('shop.reviewRemark'),
                    cell: ({ row: { original: order } }) => order.review_remark || '-',
                  },
                  {
                    id: 'orderTime',
                    header: t('shop.orderTime'),
                    cell: ({ row: { original: order } }) => formatDateTime(order.created_at),
                  },
                ]}
                pagination={{
                  page: orderPage,
                  pageSize: orderPageSize,
                  total: orderTotal,
                  onPageChange: setOrderPage,
                  onPageSizeChange: (size) => {
                    setOrderPageSize(size)
                    setOrderPage(1)
                  },
                  previousLabel: t('welfareMy.pagination.prev'),
                  nextLabel: t('welfareMy.pagination.next'),
                  pageSizeLabel: t('welfareMy.pageSize'),
                }}
              />
            </div>
          ) : null}
        </TabsContent>
      </Tabs>

      <FormDialog
        open={selectedProduct !== null}
        title={t('shop.buyTitle')}
        onClose={closeBuyDialog}
        closeLabel={t('common.close')}
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={closeBuyDialog}
              isDisabled={buyLoading}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              onClick={() => void confirmBuy()}
              isDisabled={buyLoading || !selectedProduct || !canCreateOrder}
            >
              {buyLoading ? t('shopBrowse.buying') : t('shop.confirmBuy')}
            </Button>
          </>
        }
      >
        {selectedProduct ? (
          <div className="space-y-4 text-sm">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-2">
                <span className="text-muted-foreground">{t('shop.productName')}</span>
                <Input value={selectedProduct.name} disabled />
              </label>
              <label className="space-y-2">
                <span className="text-muted-foreground">{t('shop.unitPrice')}</span>
                <Input
                  value={`${formatCoin(selectedProduct.price)} ${t('shop.currency')}`}
                  disabled
                />
              </label>
              <label className="space-y-2">
                <span className="text-muted-foreground">{t('shop.quantity')}</span>
                <Input
                  type="number"
                  min={1}
                  max={buyMaxQty}
                  value={buyQuantity}
                  onChange={(event) => setBuyQuantity(Number(event.target.value))}
                />
              </label>
              <label className="space-y-2">
                <span className="text-muted-foreground">{t('shop.totalPrice')}</span>
                <Input
                  value={`${formatCoin(selectedProduct.price * buyQuantity)} ${t('shop.currency')}`}
                  disabled
                />
              </label>
            </div>
            <label className="space-y-2 block">
              <span className="text-muted-foreground">{t('shop.remark')}</span>
              <Textarea
                className="min-h-24"
                value={buyRemark}
                placeholder={t('shop.remarkPlaceholder')}
                onChange={(event) => setBuyRemark(event.target.value)}
              />
            </label>
          </div>
        ) : null}
      </FormDialog>
    </section>
  )
}
