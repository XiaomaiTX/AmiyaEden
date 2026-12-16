import { confirmAction, notifyWarning, notifySuccess } from '@/feedback/service'
import { FormDialog } from '@/components/ui/form-dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { DataTable, DEFAULT_LEDGER_PAGE_SIZE } from '@/components/ui/data-table'
import { useBusinessPage } from '@/hooks/use-business-page'
import { formatIskPlain, formatIskSmart } from '@/lib/isk'
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from '@/components/ui/table'
import { useCallback, useState } from 'react'
import {
  listSrpApplications,
  listSrpFleetOptions,
  listSrpBatchPayoutSummary,
  payoutSrpApplication,
} from '@/api/generated/client'
import {
  batchPayoutSrpAsFuxiCoin,
  batchPayoutSrpByUser,
  reviewSrpApplication,
  runSrpFleetAutoApproval,
} from '@/api/generated/client'
import { unwrapContract } from '@/api/response'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useI18n } from '@/i18n'
import { operationSalaryMessage } from '@/lib/operation-salary'
import type { SrpApplication as Application } from '@/api/generated/client'

function getErrorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback
}

export function SrpManagePage() {
  const { t } = useI18n()
  const [activeTab, setActiveTab] = useState<'pending' | 'history'>('pending')
  const [pages, setPages] = useState({ pending: 1, history: 1 })
  const [keyword, setKeyword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [autoOpen, setAutoOpen] = useState(false)
  const [fleetId, setFleetId] = useState('')
  const [autoError, setAutoError] = useState('')
  const page = pages[activeTab]
  const request = useCallback(
    () =>
      unwrapContract(
        listSrpApplications({
          current: page,
          size: DEFAULT_LEDGER_PAGE_SIZE,
          tab: activeTab,
          keyword: keyword.trim() || undefined,
        }),
        'fetch srp application list failed'
      ),
    [activeTab, page, keyword]
  )
  const list = useBusinessPage(request)
  const items = list.data?.list ?? []
  const summaryRequest = useCallback(
    () => unwrapContract(listSrpBatchPayoutSummary(), 'fetch batch payout summary failed'),
    []
  )
  const summary = useBusinessPage(summaryRequest)
  const fleetRequest = useCallback(
    () => unwrapContract(listSrpFleetOptions(), 'fetch fleet options failed'),
    []
  )
  const fleets = useBusinessPage(autoOpen ? fleetRequest : null)
  const target = fleets.data?.find((row) => row.fleet_id === fleetId.trim())
  const refresh = () => {
    list.retry()
    summary.retry()
  }
  const confirm = (title: string, message: string) =>
    confirmAction({ title, message, confirmText: title, cancelText: t('common.cancel') })
  const perform = async (action: () => Promise<boolean>) => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (await action()) {
        refresh()
        notifySuccess(t('businessList.done'))
      }
    } catch (e) {
      setError(getErrorMessage(e, t('srpManage.actionFailed')))
    } finally {
      setBusy(false)
    }
  }
  const review = (item: Application, action: 'approve' | 'reject') =>
    perform(async () => {
      if (
        action === 'reject' &&
        !(await confirm(
          t('srpManage.rejectBtn'),
          `${item.character_name} · ${item.ship_name} #${item.killmail_id}`
        ))
      )
        return false
      await unwrapContract(
        reviewSrpApplication(
          item.id,
          action === 'approve'
            ? { action, final_amount: item.final_amount || item.recommended_amount }
            : { action, review_note: t('srpManage.rejectBtn') }
        ),
        'review srp application failed'
      )
      return true
    })
  const payout = (item: Application) =>
    perform(async () => {
      const salary = await operationSalaryMessage('srp_payout', 1, t)
      const amount = item.final_amount || item.recommended_amount
      if (
        !(await confirm(
          t('srpManage.payoutBtn'),
          [
            `${item.character_name} #${item.killmail_id}`,
            `${formatIskPlain(amount)} ${t('common.isk')}`,
            t('businessList.coinMode'),
            salary,
          ].join('\n')
        ))
      )
        return false
      const result = await unwrapContract(
        payoutSrpApplication(item.id, { final_amount: amount, mode: 'fuxi_coin' }),
        'payout srp application failed'
      )
      if (result?.mail_error) notifyWarning(result.mail_error)
      return true
    })
  const batchPayout = (userId?: number) =>
    perform(async () => {
      const rows = ((await summaryRequest()) ?? []).filter(
        (row) => userId === undefined || row.user_id === userId
      )
      const count = rows.reduce((n, row) => n + row.application_count, 0)
      if (!count) {
        setError(t('businessList.none'))
        summary.retry()
        return false
      }
      const amount = rows.reduce((n, row) => n + row.total_amount, 0)
      const salary = await operationSalaryMessage('srp_payout', 1, t)
      const scope =
        userId === undefined
          ? t('businessList.allPayout')
          : t('businessList.userPayout', { name: `${rows[0].main_character_name} #${userId}` })
      const title = userId === undefined ? t('srpManage.batchPayoutBtn') : t('businessList.byUser')
      if (
        !(await confirm(
          title,
          [
            scope,
            t('businessList.count', { count }),
            `${formatIskPlain(amount)} ${t('common.isk')}`,
            t(userId === undefined ? 'businessList.coinMode' : 'businessList.manual'),
            salary,
          ].join('\n')
        ))
      )
        return false
      const result =
        userId === undefined
          ? await unwrapContract(batchPayoutSrpAsFuxiCoin({}), 'batch payout failed')
          : await unwrapContract(batchPayoutSrpByUser(userId, {}), 'batch payout by user failed')
      if (result?.mail_error) notifyWarning(result.mail_error)
      if (result && 'total_fuxi_coin' in result)
        notifySuccess(
          `${t('businessList.count', { count: result.application_count })} · ${result.total_fuxi_coin} ${t('businessList.coin')}`
        )
      return true
    })
  const autoApprove = async () => {
    if (!target || busy) return
    setBusy(true)
    setAutoError('')
    try {
      const result = await unwrapContract(
        runSrpFleetAutoApproval({ fleet_id: target.fleet_id }),
        'run fleet auto approval failed'
      )
      notifySuccess(t('businessList.approved', { count: result.approved_count }))
      setAutoOpen(false)
      setFleetId('')
      refresh()
    } catch (e) {
      setAutoError(getErrorMessage(e, t('srpManage.actionFailed')))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="space-y-4">
      <h1 className="text-xl font-semibold">{t('srpManage.title')}</h1>
      <p>{t('srpManage.subtitle')}</p>
      <Tabs
        selectedKey={activeTab}
        onSelectionChange={(key) => setActiveTab(key === 'history' ? 'history' : 'pending')}
      >
        <TabsList aria-label={t('srpManage.title')}>
          <TabsTrigger id="pending">{t('srpManage.pendingTab')}</TabsTrigger>
          <TabsTrigger id="history">{t('srpManage.historyTab')}</TabsTrigger>
        </TabsList>
        <TabsContent key={activeTab} id={activeTab} className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              className="sm:max-w-xs"
              aria-label={t('srpManage.keywordPlaceholder')}
              value={keyword}
              onChange={(e) => {
                setKeyword(e.target.value)
                setPages({ pending: 1, history: 1 })
              }}
              placeholder={t('srpManage.keywordPlaceholder')}
            />
            {keyword && (
              <Button
                variant="outline"
                onPress={() => {
                  setKeyword('')
                  setPages({ pending: 1, history: 1 })
                }}
              >
                {t('common.clearFilters')}
              </Button>
            )}
            <Button variant="outline" onPress={refresh}>
              {t('common.refresh')}
            </Button>
            {activeTab === 'pending' && (
              <>
                <Button
                  variant="outline"
                  isDisabled={busy}
                  onPress={() => {
                    setAutoError('')
                    setAutoOpen(true)
                  }}
                >
                  {t('srpManage.autoApproveBtn')}
                </Button>
                <Button
                  className="h-auto max-w-full whitespace-normal"
                  isDisabled={busy}
                  onPress={() => void batchPayout()}
                >
                  {t('businessList.allPayout')} · {t('businessList.coin')}
                </Button>
              </>
            )}
          </div>
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          <DataTable
            variant="ledger"
            ariaLabel={t('srpManage.title')}
            data={items}
            getRowId={(row) => String(row.id)}
            loading={list.loading}
            loadingText={t('srpManage.loading')}
            emptyText={t(keyword ? 'businessList.noMatch' : 'srpManage.empty')}
            error={list.failed ? t('srpManage.loadFailed') : null}
            onRetry={list.retry}
            onClearFilters={
              keyword
                ? () => {
                    setKeyword('')
                    setPages({ pending: 1, history: 1 })
                  }
                : undefined
            }
            pagination={
              list.data
                ? {
                    page,
                    pageSize: DEFAULT_LEDGER_PAGE_SIZE,
                    total: list.data.total,
                    onPageChange: (value) => setPages({ ...pages, [activeTab]: value }),
                  }
                : undefined
            }
            columns={[
              {
                id: 'killmail',
                header: t('srpManage.columns.killmail'),
                cell: ({ row: { original: item } }) => item.killmail_id,
              },
              {
                id: 'character',
                header: t('srpManage.columns.character'),
                cell: ({ row: { original: item } }) => (
                  <>
                    <div className="font-medium">{item.character_name}</div>
                    <div className="text-xs text-muted-foreground">{item.nickname || '-'}</div>
                  </>
                ),
              },
              {
                id: 'ship',
                header: t('srpManage.columns.ship'),
                cell: ({ row: { original: item } }) => item.ship_name,
              },
              {
                id: 'reviewStatus',
                header: t('srpManage.columns.reviewStatus'),
                cell: ({ row: { original: item } }) => item.review_status,
              },
              {
                id: 'finalAmount',
                header: t('srpManage.columns.finalAmount'),
                cell: ({ row: { original: item } }) => (
                  <div className="text-right tabular-nums">
                    {formatIskSmart(item.final_amount || item.recommended_amount)} {t('common.isk')}
                  </div>
                ),
              },
              {
                id: 'actions',
                header: t('srpManage.columns.actions'),
                cell: ({ row: { original: item } }) =>
                  item.review_status === 'submitted' ? (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => void review(item, 'approve')}
                        isDisabled={busy}
                      >
                        {t('srpManage.approveBtn')}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void review(item, 'reject')}
                        isDisabled={busy}
                      >
                        {t('srpManage.rejectBtn')}
                      </Button>
                    </div>
                  ) : item.review_status === 'approved' && item.payout_status === 'notpaid' ? (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void payout(item)}
                        isDisabled={busy}
                      >
                        {t('srpManage.payoutBtn')}
                      </Button>
                    </div>
                  ) : null,
              },
            ]}
          />
          {activeTab === 'pending' && (
            <div className="rounded-lg border bg-card p-5">
              {summary.failed && (
                <p role="alert">
                  {t('srpManage.loadFailed')}
                  <Button onPress={summary.retry}>{t('businessList.retry')}</Button>
                </p>
              )}
              {summary.loading && <p>{t('srpManage.loading')}</p>}
              {summary.data?.length === 0 && <p>{t('businessList.none')}</p>}
              <h2 className="text-lg font-semibold">{t('srpManage.batchSummaryTitle')}</h2>
              <div className="mt-4 overflow-x-auto">
                <Table className="min-w-full text-sm">
                  <TableHeader>
                    <TableRow className="border-b bg-muted/40 text-left">
                      <TableHead className="px-3 py-2">{t('srpManage.columns.user')}</TableHead>
                      <TableHead className="px-3 py-2">{t('srpManage.columns.amount')}</TableHead>
                      <TableHead className="px-3 py-2">{t('srpManage.columns.count')}</TableHead>
                      <TableHead>{t('srpManage.columns.actions')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {summary.data?.map((row) => (
                      <TableRow key={row.user_id} className="border-b">
                        <TableCell className="px-3 py-2">{row.main_character_name}</TableCell>
                        <TableCell className="px-3 py-2">
                          {formatIskSmart(row.total_amount)} {t('common.isk')}
                        </TableCell>
                        <TableCell className="px-3 py-2">{row.application_count}</TableCell>
                        <TableCell>
                          <Button
                            variant="outline"
                            isDisabled={busy}
                            onPress={() => void batchPayout(row.user_id)}
                          >
                            {t('businessList.byUser')} · {t('common.isk')}
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}
        </TabsContent>
      </Tabs>
      <FormDialog
        open={autoOpen}
        onClose={() => {
          if (!busy) setAutoOpen(false)
        }}
        title={t('srpManage.autoApproveBtn')}
        closeLabel={t('common.cancel')}
        footer={
          <Button isDisabled={!target || busy} onPress={() => void autoApprove()}>
            {t('srpManage.autoApproveBtn')}
          </Button>
        }
      >
        <label>
          {t('businessList.fleetId')}
          <Input
            list="srp-fleets"
            value={fleetId}
            disabled={busy}
            onChange={(e) => {
              setFleetId(e.target.value)
              setAutoError('')
            }}
          />
        </label>
        <datalist id="srp-fleets">
          {fleets.data?.map((row) => (
            <option key={row.fleet_id} value={row.fleet_id}>
              {row.fleet_title} · {row.fleet_fc_name}
            </option>
          ))}
        </datalist>
        {fleets.loading && <p>{t('srpManage.loading')}</p>}
        {fleets.failed && (
          <p role="alert">
            {t('srpManage.loadFailed')}
            <Button onPress={fleets.retry}>{t('businessList.retry')}</Button>
          </p>
        )}
        {fleets.data && !target && (fleetId || !fleets.data.length) && (
          <p>{t('businessList.noMatch')}</p>
        )}
        {target && (
          <p>
            {target.fleet_title} · {target.fleet_fc_name} ·{' '}
            {t('businessList.fleet', { id: target.fleet_id })}
          </p>
        )}
        {autoError && (
          <p role="alert" className="text-destructive">
            {autoError}
          </p>
        )}
      </FormDialog>
    </section>
  )
}
