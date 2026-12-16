import { confirmAction } from '@/feedback/service'
import { Tabs, TabsContent, TabsTrigger, TabsList } from '@/components/ui/tabs'
import { DataTable, DEFAULT_LEDGER_PAGE_SIZE } from '@/components/ui/data-table'
import { useBusinessPage } from '@/hooks/use-business-page'
import { Input } from '@/components/ui/input'
import { useCallback, useState } from 'react'
import {
  adminDeleteWelfareApplication,
  adminListWelfareApplications,
  adminReviewWelfareApplication,
} from '@/api/generated/client'
import { unwrapContract } from '@/api/response'
import { Button } from '@/components/ui/button'
import { useI18n } from '@/i18n'
import { operationSalaryMessage } from '@/lib/operation-salary'
import type { WelfareAdminApplication as AdminApplication } from '@/api/generated/client'

function getErrorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback
}

function formatTime(value: string | null) {
  if (!value) return '-'
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString()
}

export function WelfareApprovalPage() {
  const { t } = useI18n()
  const [error, setError] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<'pending' | 'history'>('pending')
  const [actionId, setActionId] = useState<number | null>(null)
  const [keyword, setKeyword] = useState('')
  const [pendingPage, setPendingPage] = useState(1)
  const [historyPage, setHistoryPage] = useState(1)
  const pendingRequest = useCallback(
    () =>
      unwrapContract(
        adminListWelfareApplications({
          current: pendingPage,
          size: DEFAULT_LEDGER_PAGE_SIZE,
          status: 'requested',
        }),
        'list welfare applications failed'
      ),
    [pendingPage]
  )
  const historyRequest = useCallback(
    () =>
      unwrapContract(
        adminListWelfareApplications({
          current: historyPage,
          size: DEFAULT_LEDGER_PAGE_SIZE,
          status: 'delivered,rejected',
          keyword: keyword.trim() || undefined,
        }),
        'list welfare applications failed'
      ),
    [historyPage, keyword]
  )
  const pending = useBusinessPage(pendingRequest)
  const history = useBusinessPage(historyRequest)
  const list = activeTab === 'pending' ? pending : history
  const items = list.data?.list ?? []
  const confirm = (item: AdminApplication, title: string, detail: string) =>
    confirmAction({
      title,
      message: `${item.character_name} · ${item.welfare_name} #${item.id}\n${detail}`,
      confirmText: title,
      cancelText: t('common.cancel'),
    })
  const review = async (item: AdminApplication, action: 'deliver' | 'reject') => {
    if (actionId !== null) return
    const id = item.id
    setActionId(id)
    setError(null)
    try {
      const title = t(
        action === 'deliver' ? 'welfareApproval.deliverBtn' : 'welfareApproval.rejectBtn'
      )
      const detail =
        action === 'deliver' ? await operationSalaryMessage('welfare_delivery', 1, t) : title
      if (!(await confirm(item, title, detail))) return
      const result = await unwrapContract(
        adminReviewWelfareApplication({ id, action }),
        'review welfare application failed'
      )
      if (result?.outcome === 'auto_rejected') {
        const reason = result.eligibility_reason
          ? t(`welfareApproval.eligibilityReasons.${result.eligibility_reason}`)
          : t('welfareApproval.eligibilityReasons.unknown')
        setError(t('welfareApproval.autoRejected', { reason }))
      }
      pending.retry()
      history.retry()
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, t('welfareApproval.actionFailed')))
    } finally {
      setActionId(null)
    }
  }

  const removeHistory = async (item: AdminApplication) => {
    const id = item.id
    if (
      actionId !== null ||
      !(await confirm(item, t('common.delete'), t('welfareApproval.deleteConfirm')))
    )
      return

    setActionId(id)
    try {
      await unwrapContract(
        adminDeleteWelfareApplication({ id }),
        'delete welfare application failed'
      )
      history.retry()
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, t('welfareApproval.deleteFailed')))
    } finally {
      setActionId(null)
    }
  }

  return (
    <section className="space-y-4">
      <div className="rounded-lg border bg-card p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h1 className="text-xl font-semibold">{t('welfareApproval.title')}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{t('welfareApproval.subtitle')}</p>
          </div>
        </div>
      </div>
      <Tabs
        selectedKey={activeTab}
        onSelectionChange={(key) => {
          setActiveTab(key === 'history' ? 'history' : 'pending')
          setError(null)
        }}
      >
        <TabsList aria-label={t('welfareApproval.title')}>
          <TabsTrigger id="pending">{t('welfareApproval.pendingTab')}</TabsTrigger>
          <TabsTrigger id="history">{t('welfareApproval.historyTab')}</TabsTrigger>
        </TabsList>
        <TabsContent id={activeTab} key={activeTab} className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {activeTab === 'history' && (
              <Input
                className="sm:max-w-xs"
                aria-label={t('welfareApproval.keywordPlaceholder')}
                value={keyword}
                placeholder={t('welfareApproval.keywordPlaceholder')}
                onChange={(e) => {
                  setKeyword(e.target.value)
                  setHistoryPage(1)
                }}
              />
            )}
            <Button variant="outline" onPress={list.retry}>
              {t('common.refresh')}
            </Button>
          </div>
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          <DataTable
            variant="ledger"
            ariaLabel={t('welfareApproval.title')}
            data={items}
            getRowId={(row) => String(row.id)}
            loading={list.loading}
            loadingText={t('welfareApproval.loading')}
            emptyText={t(
              activeTab === 'history' && keyword ? 'businessList.noMatch' : 'welfareApproval.empty'
            )}
            error={list.failed ? t('welfareApproval.loadFailed') : null}
            onRetry={list.retry}
            onClearFilters={
              activeTab === 'history' && keyword
                ? () => {
                    setKeyword('')
                    setHistoryPage(1)
                  }
                : undefined
            }
            pagination={
              list.data
                ? {
                    page: activeTab === 'pending' ? pendingPage : historyPage,
                    pageSize: DEFAULT_LEDGER_PAGE_SIZE,
                    total: list.data.total,
                    onPageChange: activeTab === 'pending' ? setPendingPage : setHistoryPage,
                  }
                : undefined
            }
            columns={[
              {
                id: 'character',
                header: t('welfareApproval.columns.character'),
                cell: ({ row: { original: item } }) => item.character_name,
              },
              {
                id: 'welfare',
                header: t('welfareApproval.columns.welfare'),
                cell: ({ row: { original: item } }) => (
                  <>
                    <div className="font-medium">{item.welfare_name}</div>
                    <div className="text-xs text-muted-foreground">{item.welfare_description}</div>
                  </>
                ),
              },
              {
                id: 'status',
                header: t('welfareApproval.columns.status'),
                cell: ({ row: { original: item } }) => item.status,
              },
              {
                id: 'reviewer',
                header: t('welfareApproval.columns.reviewer'),
                cell: ({ row: { original: item } }) => item.reviewer_name || '-',
              },
              {
                id: 'appliedAt',
                header: t('welfareApproval.columns.appliedAt'),
                cell: ({ row: { original: item } }) => formatTime(item.created_at),
              },
              {
                id: 'actions',
                header: t('welfareApproval.columns.actions'),
                cell: ({ row: { original: item } }) =>
                  activeTab === 'pending' ? (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => void review(item, 'deliver')}
                        isDisabled={actionId !== null}
                      >
                        {t('welfareApproval.deliverBtn')}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void review(item, 'reject')}
                        isDisabled={actionId !== null}
                      >
                        {t('welfareApproval.rejectBtn')}
                      </Button>
                    </div>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void removeHistory(item)}
                      isDisabled={actionId !== null}
                    >
                      {t('common.delete')}
                    </Button>
                  ),
              },
            ]}
          />
        </TabsContent>
      </Tabs>
    </section>
  )
}
