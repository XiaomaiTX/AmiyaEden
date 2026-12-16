import { DataTable, DEFAULT_LEDGER_PAGE_SIZE } from '@/components/ui/data-table'
import { useBusinessPage } from '@/hooks/use-business-page'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { listMySrpApplications, getMySrpKillmails } from '@/api/generated/client'
import { getSrpKillmailDetail, submitSrpApplication } from '@/api/generated/client'
import { unwrapContract } from '@/api/response'
import { Button } from '@/components/ui/button'
import { useI18n } from '@/i18n'
import type {
  SrpKillmail as FleetKillmailItem,
  SrpKillmailDetail as KillmailDetailResponse,
} from '@/api/generated/client'

function getErrorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback
}

function formatTime(value: string) {
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString()
}

export function SrpApplyPage() {
  const { t } = useI18n()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [killmails, setKillmails] = useState<FleetKillmailItem[]>([])
  const [page, setPage] = useState(1)
  const request = useCallback(
    () =>
      unwrapContract(
        listMySrpApplications({ current: page, size: DEFAULT_LEDGER_PAGE_SIZE }),
        'fetch my srp applications failed'
      ),
    [page]
  )
  const list = useBusinessPage(request)
  const applications = list.data?.list ?? []
  const [selectedKillmailId, setSelectedKillmailId] = useState<number>(0)
  const [note, setNote] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [detail, setDetail] = useState<KillmailDetailResponse | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)

  const loadData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const killmailList = await unwrapContract(
        getMySrpKillmails({ limit: 50, exclude_submitted: true }),
        'fetch my killmails failed'
      ).then((data) => data ?? [])
      setKillmails(killmailList ?? [])

      setSelectedKillmailId((current) => current || killmailList?.[0]?.killmail_id || 0)
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, t('srpApply.loadFailed')))
      setKillmails([])
    } finally {
      setLoading(false)
    }
  }, [t])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadData()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [loadData])

  const selectedKillmail = useMemo(
    () => killmails.find((killmail) => killmail.killmail_id === selectedKillmailId) ?? null,
    [killmails, selectedKillmailId]
  )

  useEffect(() => {
    if (!selectedKillmailId) {
      const timer = window.setTimeout(() => {
        setDetail(null)
      }, 0)
      return () => window.clearTimeout(timer)
    }

    let cancelled = false
    const loadDetail = async () => {
      setDetailLoading(true)
      try {
        const response = await unwrapContract(
          getSrpKillmailDetail({ killmail_id: selectedKillmailId }),
          'fetch killmail detail failed'
        )
        if (!cancelled) setDetail(response)
      } catch (caughtError) {
        if (!cancelled) setError(getErrorMessage(caughtError, t('srpApply.detailLoadFailed')))
      } finally {
        if (!cancelled) setDetailLoading(false)
      }
    }

    void loadDetail()
    return () => {
      cancelled = true
    }
  }, [selectedKillmailId, t])

  const submit = async () => {
    if (!selectedKillmail) return
    setSubmitting(true)
    try {
      await unwrapContract(
        submitSrpApplication({
          character_id: selectedKillmail.character_id,
          killmail_id: selectedKillmail.killmail_id,
          note: note.trim() || undefined,
        }),
        'submit srp application failed'
      )
      setNote('')
      setPage(1)
      list.retry()
      await loadData()
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, t('srpApply.submitFailed')))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section className="space-y-4">
      <div className="rounded-lg border bg-card p-5">
        <h1 className="text-xl font-semibold">{t('srpApply.title')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t('srpApply.subtitle')}</p>
      </div>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {loading ? <p className="text-sm text-muted-foreground">{t('srpApply.loading')}</p> : null}

      <div className="grid gap-4 xl:grid-cols-2">
        <div className="rounded-lg border bg-card p-5">
          <h2 className="text-lg font-semibold">{t('srpApply.formTitle')}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t('srpApply.formHint')}</p>

          <div className="mt-4 space-y-4">
            <label className="space-y-2 block">
              <span className="text-sm text-muted-foreground">{t('srpApply.killmail')}</span>
              <Select
                selectedKey={String(selectedKillmailId ?? '')}
                onSelectionChange={(key) =>
                  ((value) => setSelectedKillmailId(Number(value)))(String(key))
                }
              >
                <SelectTrigger className="h-10 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {killmails.map((killmail) => (
                    <SelectItem key={killmail.killmail_id} id={String(killmail.killmail_id ?? '')}>
                      {killmail.killmail_id} - {killmail.victim_name} -{' '}
                      {formatTime(killmail.killmail_time)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>

            <label className="space-y-2 block">
              <span className="text-sm text-muted-foreground">{t('srpApply.note')}</span>
              <Textarea
                className="min-h-24"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder={t('srpApply.notePlaceholder')}
              />
            </label>

            <Button
              type="button"
              onClick={() => void submit()}
              isDisabled={submitting || !selectedKillmail}
            >
              {submitting ? t('srpApply.submitting') : t('srpApply.submitBtn')}
            </Button>
          </div>
        </div>

        <div className="rounded-lg border bg-card p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">{t('srpApply.previewTitle')}</h2>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                list.retry()
                void loadData()
              }}
            >
              {t('common.refresh')}
            </Button>
          </div>

          <div className="mt-4 space-y-3 text-sm">
            {detailLoading ? (
              <p className="text-muted-foreground">{t('srpApply.detailLoading')}</p>
            ) : null}
            {detail ? (
              <div className="rounded-lg border bg-background p-4 space-y-2">
                <p>
                  <span className="font-medium">{t('srpApply.killmail')}:</span>{' '}
                  {detail.killmail_id}
                </p>
                <p>
                  <span className="font-medium">{t('srpApply.ship')}:</span> {detail.ship_name}
                </p>
                <p>
                  <span className="font-medium">{t('srpApply.system')}:</span> {detail.system_name}
                </p>
                <p>
                  <span className="font-medium">{t('srpApply.character')}:</span>{' '}
                  {detail.character_name}
                </p>
                <p>
                  <span className="font-medium">{t('srpApply.janiceAmount')}:</span>{' '}
                  {detail.janice_amount ?? '-'}
                </p>
              </div>
            ) : (
              <p className="text-muted-foreground">{t('srpApply.detailEmpty')}</p>
            )}
          </div>
        </div>
      </div>

      <div className="rounded-lg border bg-card p-5">
        <h2 className="text-lg font-semibold">{t('srpApply.myApplications')}</h2>
        <DataTable
          variant="ledger"
          ariaLabel={t('srpApply.myApplications')}
          data={applications}
          getRowId={(row) => String(row.id)}
          loading={list.loading}
          loadingText={t('srpApply.loading')}
          emptyText={t('srpApply.empty')}
          error={list.failed ? t('srpApply.loadFailed') : null}
          onRetry={list.retry}
          pagination={
            list.data
              ? {
                  page,
                  pageSize: DEFAULT_LEDGER_PAGE_SIZE,
                  total: list.data.total,
                  onPageChange: setPage,
                }
              : undefined
          }
          columns={[
            {
              id: 'killmail',
              header: t('srpApply.columns.killmail'),
              cell: ({ row: { original: application } }) => application.killmail_id,
            },
            {
              id: 'character',
              header: t('srpApply.columns.character'),
              cell: ({ row: { original: application } }) => application.character_name,
            },
            {
              id: 'ship',
              header: t('srpApply.columns.ship'),
              cell: ({ row: { original: application } }) => application.ship_name,
            },
            {
              id: 'reviewStatus',
              header: t('srpApply.columns.reviewStatus'),
              cell: ({ row: { original: application } }) => application.review_status,
            },
            {
              id: 'payoutStatus',
              header: t('srpApply.columns.payoutStatus'),
              cell: ({ row: { original: application } }) => application.payout_status,
            },
          ]}
        />
      </div>
    </section>
  )
}
