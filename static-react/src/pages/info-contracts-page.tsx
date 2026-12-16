import { DataTable, DEFAULT_LEDGER_PAGE_SIZE } from '@/components/ui/data-table'
import { useInfoLanguage } from '@/hooks/use-business-page'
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
import { useEffect, useState } from 'react'
import { getContractDetail, getContracts } from '@/api/generated/client'
import { unwrapContract } from '@/api/response'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { formatIskPlain } from '@/lib/isk'
import { useI18n } from '@/i18n'
import type {
  InfoContractBid,
  InfoContractListItem,
  InfoContractItemDetail,
} from '@/api/generated/client'

type ContractDetailState = {
  items: InfoContractItemDetail[]
  bids: InfoContractBid[]
}

function getErrorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback
}

function formatTime(value: string | undefined) {
  if (!value) return '-'
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString()
}

function contractTypeTone(type: string) {
  switch (type) {
    case 'item_exchange':
      return 'bg-info/10 text-info'
    case 'auction':
      return 'bg-warning/10 text-warning'
    case 'courier':
      return 'bg-success/10 text-success-foreground'
    case 'loan':
      return 'bg-primary/10 text-primary'
    default:
      return 'bg-muted text-muted-foreground'
  }
}

function contractStatusTone(status: string) {
  switch (status) {
    case 'outstanding':
      return 'bg-info/10 text-info'
    case 'in_progress':
      return 'bg-warning/10 text-warning'
    case 'finished':
      return 'bg-success/10 text-success-foreground'
    case 'rejected':
    case 'failed':
      return 'bg-destructive/10 text-destructive'
    default:
      return 'bg-muted text-muted-foreground'
  }
}

function formatContractTypeLabel(t: ReturnType<typeof useI18n>['t'], type: string) {
  const key = `infoContracts.types.${type}`
  const translated = t(key)
  return translated === key ? type : translated
}

function formatContractStatusLabel(t: ReturnType<typeof useI18n>['t'], status: string) {
  const key = `infoContracts.statuses.${status}`
  const translated = t(key)
  return translated === key ? status : translated
}

function ContractMeta({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border bg-background px-3 py-2">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 text-sm font-medium">{value}</div>
    </div>
  )
}

export function InfoContractsPage() {
  const { t } = useI18n()
  const language = useInfoLanguage()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [contracts, setContracts] = useState<InfoContractListItem[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_LEDGER_PAGE_SIZE)
  const [filterType, setFilterType] = useState('')
  const [filterStatus, setFilterStatus] = useState('')
  const [refreshToken, setRefreshToken] = useState(0)
  const [detailOpen, setDetailOpen] = useState(false)
  const [selectedContract, setSelectedContract] = useState<InfoContractListItem | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)
  const [detailData, setDetailData] = useState<ContractDetailState | null>(null)

  useEffect(() => {
    let cancelled = false

    const loadData = async () => {
      setLoading(true)
      setError(null)

      try {
        const response = await unwrapContract(
          getContracts({
            current: page,
            size: pageSize,
            type: filterType || undefined,
            status: filterStatus || undefined,
            language,
          }),
          'fetch contracts failed'
        )

        if (cancelled) {
          return
        }

        setContracts(response.list)
        setTotal(response.total)
        setPage(response.page)
      } catch (caughtError) {
        if (!cancelled) {
          setError(getErrorMessage(caughtError, t('infoContracts.loadFailed')))
          setContracts([])
          setTotal(0)
        }
      } finally {
        if (!cancelled) {
          setLoading(false)
        }
      }
    }

    void loadData()

    return () => {
      cancelled = true
    }
  }, [filterStatus, filterType, page, pageSize, refreshToken, language, t])

  useEffect(() => {
    if (!detailOpen || !selectedContract) {
      return
    }

    let cancelled = false

    const loadDetail = async () => {
      setDetailLoading(true)
      setDetailError(null)
      setDetailData(null)

      try {
        const response = await unwrapContract(
          getContractDetail({
            character_id: selectedContract.character_id,
            contract_id: selectedContract.contract_id,
            language,
          }),
          'fetch contract detail failed'
        )

        if (!cancelled) {
          setDetailData(response)
        }
      } catch (caughtError) {
        if (!cancelled) {
          setDetailError(getErrorMessage(caughtError, t('infoContracts.detailLoadFailed')))
        }
      } finally {
        if (!cancelled) {
          setDetailLoading(false)
        }
      }
    }

    void loadDetail()

    return () => {
      cancelled = true
    }
  }, [detailOpen, selectedContract, language, t])

  const sortedBids = [...(detailData?.bids ?? [])].sort((left, right) => right.amount - left.amount)

  return (
    <section className="space-y-4">
      <div className="rounded-lg border bg-card p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h1 className="text-xl font-semibold">{t('infoContracts.title')}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{t('infoContracts.subtitle')}</p>
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <label className="space-y-1">
              <span className="text-sm text-muted-foreground">
                {t('infoContracts.filters.type')}
              </span>
              <Select
                aria-label={t('infoContracts.filters.type')}
                selectedKey={String(filterType ?? '')}
                onSelectionChange={(key) =>
                  ((value) => {
                    setFilterType(value)
                    setPage(1)
                  })(String(key))
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem id="">{t('infoContracts.allTypes')}</SelectItem>
                  <SelectItem id="item_exchange">
                    {t('infoContracts.types.item_exchange')}
                  </SelectItem>
                  <SelectItem id="auction">{t('infoContracts.types.auction')}</SelectItem>
                  <SelectItem id="courier">{t('infoContracts.types.courier')}</SelectItem>
                  <SelectItem id="loan">{t('infoContracts.types.loan')}</SelectItem>
                </SelectContent>
              </Select>
            </label>

            <label className="space-y-1">
              <span className="text-sm text-muted-foreground">
                {t('infoContracts.filters.status')}
              </span>
              <Select
                aria-label={t('infoContracts.filters.status')}
                selectedKey={String(filterStatus ?? '')}
                onSelectionChange={(key) =>
                  ((value) => {
                    setFilterStatus(value)
                    setPage(1)
                  })(String(key))
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem id="">{t('infoContracts.allStatuses')}</SelectItem>
                  <SelectItem id="outstanding">
                    {t('infoContracts.statuses.outstanding')}
                  </SelectItem>
                  <SelectItem id="in_progress">
                    {t('infoContracts.statuses.in_progress')}
                  </SelectItem>
                  <SelectItem id="finished">{t('infoContracts.statuses.finished')}</SelectItem>
                  <SelectItem id="cancelled">{t('infoContracts.statuses.cancelled')}</SelectItem>
                  <SelectItem id="rejected">{t('infoContracts.statuses.rejected')}</SelectItem>
                  <SelectItem id="failed">{t('infoContracts.statuses.failed')}</SelectItem>
                  <SelectItem id="deleted">{t('infoContracts.statuses.deleted')}</SelectItem>
                  <SelectItem id="reversed">{t('infoContracts.statuses.reversed')}</SelectItem>
                </SelectContent>
              </Select>
            </label>

            <Button
              type="button"
              variant="outline"
              onClick={() => setRefreshToken((current) => current + 1)}
              isDisabled={loading}
            >
              {t('common.refresh')}
            </Button>
          </div>
        </div>
      </div>

      <DataTable
        variant="ledger"
        ariaLabel={t('infoContracts.title')}
        data={contracts}
        getRowId={(row) => `${row.character_id}:${row.contract_id}`}
        loading={loading}
        error={error}
        loadingText={t('infoContracts.loading')}
        emptyText={t(filterType || filterStatus ? 'businessList.noMatch' : 'infoContracts.empty')}
        onRetry={() => setRefreshToken((v) => v + 1)}
        onClearFilters={
          filterType || filterStatus
            ? () => {
                setFilterType('')
                setFilterStatus('')
                setPage(1)
              }
            : undefined
        }
        pagination={{
          page,
          pageSize,
          total,
          onPageChange: setPage,
          onPageSizeChange: (size) => {
            setPageSize(size)
            setPage(1)
          },
          pageSizeOptions: [20, 50, 100, 200],
          previousLabel: t('businessList.previous'),
          nextLabel: t('businessList.next'),
          pageSizeLabel: t('infoContracts.pageSize'),
        }}
        columns={[
          {
            id: 'type',
            header: t('infoContracts.columns.type'),
            cell: ({ row: { original: contract } }) => (
              <div className="">
                <Badge className={contractTypeTone(contract.type)}>
                  {formatContractTypeLabel(t, contract.type)}
                </Badge>
              </div>
            ),
          },
          {
            id: 'status',
            header: t('infoContracts.columns.status'),
            cell: ({ row: { original: contract } }) => (
              <div className="">
                <Badge className={contractStatusTone(contract.status)}>
                  {formatContractStatusLabel(t, contract.status)}
                </Badge>
              </div>
            ),
          },
          {
            id: 'title',
            header: t('infoContracts.columns.title'),
            cell: ({ row: { original: contract } }) => (
              <div className="">
                <div className="font-medium">{contract.title ?? `#${contract.contract_id}`}</div>
                <div className="text-xs text-muted-foreground">
                  {contract.for_corporation
                    ? t('infoContracts.forCorporation')
                    : t('infoContracts.forPersonal')}
                </div>
              </div>
            ),
          },
          {
            id: 'price',
            header: t('infoContracts.columns.price'),
            cell: ({ row: { original: contract } }) => (
              <div className="text-right tabular-nums">
                {contract.price == null ? '-' : formatIskPlain(contract.price)}
              </div>
            ),
          },
          {
            id: 'reward',
            header: t('infoContracts.columns.reward'),
            cell: ({ row: { original: contract } }) => (
              <div className="text-right tabular-nums">
                {contract.reward == null ? '-' : formatIskPlain(contract.reward)}
              </div>
            ),
          },
          {
            id: 'owner',
            header: t('infoContracts.columns.owner'),
            cell: ({ row: { original: contract } }) => (
              <div className="">
                <div>{contract.character_name}</div>
                <div className="text-xs text-muted-foreground">{contract.character_id}</div>
              </div>
            ),
          },
          {
            id: 'expiry',
            header: t('infoContracts.columns.expiry'),
            cell: ({ row: { original: contract } }) => (
              <div className="">{formatTime(contract.date_expired)}</div>
            ),
          },
          {
            id: 'actions',
            header: t('infoContracts.columns.actions'),
            cell: ({ row: { original: contract } }) => (
              <div className="">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setSelectedContract(contract)
                    setDetailOpen(true)
                  }}
                >
                  {t('infoContracts.actions.viewDetail')}
                </Button>
              </div>
            ),
          },
        ]}
      />
      <Sheet isOpen={detailOpen} onOpenChange={setDetailOpen}>
        <SheetContent className="w-full sm:max-w-2xl">
          <SheetHeader>
            <SheetTitle>
              {selectedContract?.title ??
                (selectedContract
                  ? `#${selectedContract.contract_id}`
                  : t('infoContracts.detailTitle'))}
            </SheetTitle>
            <SheetDescription>
              {selectedContract
                ? `${formatContractTypeLabel(t, selectedContract.type)} · ${formatContractStatusLabel(t, selectedContract.status)}`
                : t('infoContracts.detailHint')}
            </SheetDescription>
          </SheetHeader>

          <div className="space-y-4 px-4 pb-4">
            {selectedContract ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <ContractMeta
                  label={t('infoContracts.detail.character')}
                  value={`${selectedContract.character_name} (${selectedContract.character_id})`}
                />
                <ContractMeta
                  label={t('infoContracts.detail.owner')}
                  value={`${selectedContract.for_corporation ? t('infoContracts.detail.corporation') : t('infoContracts.detail.personal')}`}
                />
                <ContractMeta
                  label={t('infoContracts.detail.issued')}
                  value={formatTime(selectedContract.date_issued)}
                />
                <ContractMeta
                  label={t('infoContracts.detail.expires')}
                  value={formatTime(selectedContract.date_expired)}
                />
              </div>
            ) : null}

            {detailLoading ? (
              <p className="text-sm text-muted-foreground">{t('infoContracts.detailLoading')}</p>
            ) : null}
            {detailError ? <p className="text-sm text-destructive">{detailError}</p> : null}

            {!detailLoading && !detailError && detailData?.items?.length ? (
              <div className="space-y-2">
                <h3 className="text-sm font-semibold">{t('infoContracts.detail.items')}</h3>
                <div className="overflow-hidden rounded-lg border">
                  <Table className="min-w-full text-sm">
                    <TableHeader>
                      <TableRow className="border-b bg-muted/40 text-left">
                        <TableHead className="px-3 py-2" />
                        <TableHead className="px-3 py-2">
                          {t('infoContracts.detail.itemName')}
                        </TableHead>
                        <TableHead className="px-3 py-2">
                          {t('infoContracts.detail.itemGroup')}
                        </TableHead>
                        <TableHead className="px-3 py-2">
                          {t('infoContracts.detail.itemQty')}
                        </TableHead>
                        <TableHead className="px-3 py-2">
                          {t('infoContracts.detail.itemIncluded')}
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {detailData.items.map((item) => (
                        <TableRow key={`${item.type_id}-${item.type_name}`} className="border-b">
                          <TableCell className="px-3 py-2">
                            <img
                              alt=""
                              className="h-7 w-7"
                              loading="lazy"
                              src={`https://images.evetech.net/types/${item.type_id}/icon?size=32`}
                            />
                          </TableCell>
                          <TableCell className="px-3 py-2">{item.type_name}</TableCell>
                          <TableCell className="px-3 py-2">{item.group_name}</TableCell>
                          <TableCell className="px-3 py-2 text-right">{item.quantity}</TableCell>
                          <TableCell className="px-3 py-2">
                            {item.is_included ? '✓' : '✗'}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>
            ) : null}

            {!detailLoading &&
            !detailError &&
            selectedContract?.type === 'auction' &&
            sortedBids.length > 0 ? (
              <div className="space-y-2">
                <h3 className="text-sm font-semibold">{t('infoContracts.detail.bids')}</h3>
                <div className="overflow-hidden rounded-lg border">
                  <Table className="min-w-full text-sm">
                    <TableHeader>
                      <TableRow className="border-b bg-muted/40 text-left">
                        <TableHead className="px-3 py-2">
                          {t('infoContracts.detail.bidAmount')}
                        </TableHead>
                        <TableHead className="px-3 py-2">
                          {t('infoContracts.detail.bidder')}
                        </TableHead>
                        <TableHead className="px-3 py-2">
                          {t('infoContracts.detail.bidTime')}
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {sortedBids.map((bid) => (
                        <TableRow key={bid.bid_id} className="border-b">
                          <TableCell className="px-3 py-2 font-medium">
                            {formatIskPlain(bid.amount)}
                          </TableCell>
                          <TableCell className="px-3 py-2">{bid.bidder_id}</TableCell>
                          <TableCell className="px-3 py-2">{formatTime(bid.date_bid)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>
            ) : null}

            {!detailLoading &&
            !detailError &&
            detailData &&
            detailData.items.length === 0 &&
            !(selectedContract?.type === 'auction' && sortedBids.length > 0) ? (
              <p className="text-sm text-muted-foreground">{t('infoContracts.detail.empty')}</p>
            ) : null}
          </div>
        </SheetContent>
      </Sheet>
    </section>
  )
}
