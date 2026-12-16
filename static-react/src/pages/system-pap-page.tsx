import { DataTable, DEFAULT_LEDGER_PAGE_SIZE } from '@/components/ui/data-table'
import { confirmAction } from '@/feedback/service'
import { Textarea } from '@/components/ui/textarea'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  getAllAlliancePAP,
  importAlliancePAP,
  settleMonth,
  triggerFetch,
} from '@/api/generated/client'
import { unwrapContract } from '@/api/response'
import { notifyError, notifySuccess } from '@/feedback'
import { useI18n } from '@/i18n'
import type {
  FleetAlliancePAPSummary,
  PAPImportInfo as AlliancePAPImportInfo,
} from '@/api/generated/client'
import { FormDialog } from '@/components/ui/form-dialog'
import { formatDateTime } from './shop-page-utils'

const currentMonth = new Date().toISOString().slice(0, 7)

type ImportDraft = {
  content: string
}

export function SystemPAPPage() {
  const { t } = useI18n()
  const [month, setMonth] = useState(currentMonth)
  const [loading, setLoading] = useState(true)
  const [refreshSeed, setRefreshSeed] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [rows, setRows] = useState<NonNullable<FleetAlliancePAPSummary>[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_LEDGER_PAGE_SIZE)
  const [fetching, setFetching] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [importSaving, setImportSaving] = useState(false)
  const [importDraft, setImportDraft] = useState<ImportDraft>({ content: '' })
  const [settling, setSettling] = useState(false)

  const [year, monthNumber] = useMemo(() => {
    const [yearStr, monthStr] = month.split('-')
    return [Number(yearStr), Number(monthStr)] as const
  }, [month])

  const loadData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const response = await unwrapContract(
        getAllAlliancePAP({
          current: page,
          size: pageSize,
          year,
          month: monthNumber,
        }),
        'fetch all alliance pap failed'
      )
      setRows(response.list?.filter((row) => row !== null) ?? [])
      setTotal(response.total ?? 0)
      setPage(response.page ?? page)
      setPageSize(response.pageSize ?? pageSize)
    } catch {
      setError(t('alliancePap.messages.loadFailed'))
      setRows([])
      setTotal(0)
    } finally {
      setLoading(false)
    }
  }, [monthNumber, page, pageSize, t, year])

  useEffect(() => {
    let active = true
    void (async () => {
      if (!active) {
        return
      }
      await loadData()
    })()

    return () => {
      active = false
    }
  }, [loadData, refreshSeed])

  const handleFetch = async () => {
    setFetching(true)
    try {
      await unwrapContract(
        triggerFetch({ year, month: monthNumber }),
        'trigger alliance pap fetch failed'
      )
      notifySuccess(t('alliancePap.messages.fetchTriggered'))
      setRefreshSeed((current) => current + 1)
    } catch {
      notifyError(t('alliancePap.messages.fetchFailed'))
    } finally {
      setFetching(false)
    }
  }

  const handleSettle = async () => {
    if (
      !(await confirmAction({
        title: t('alliancePap.actions.settle'),
        message: t('adminActions.papScope', { month }),
        confirmText: t('alliancePap.actions.settle'),
        cancelText: t('common.cancel'),
      }))
    ) {
      return
    }

    setSettling(true)
    try {
      await unwrapContract(settleMonth({ year, month: monthNumber }), 'settle alliance pap failed')
      notifySuccess(t('alliancePap.messages.settleSuccess'))
      setRefreshSeed((current) => current + 1)
    } catch {
      notifyError(t('alliancePap.messages.settleFailed'))
    } finally {
      setSettling(false)
    }
  }

  const handleImport = async () => {
    const rowsToImport = parseImportRows(importDraft.content)
    if (rowsToImport.length === 0) {
      notifyError(t('alliancePap.messages.importNoData'))
      return
    }

    setImportSaving(true)
    let success = 0
    try {
      for (const item of rowsToImport) {
        await unwrapContract(
          importAlliancePAP({
            year,
            month: monthNumber,
            data: item,
          }),
          'import alliance pap failed'
        )
        success += 1
      }
      notifySuccess(t('alliancePap.messages.importSuccess', { count: success }))
      setImportOpen(false)
      setImportDraft({ content: '' })
      setRefreshSeed((current) => current + 1)
    } catch {
      notifyError(t('alliancePap.messages.importFailed'))
    } finally {
      setImportSaving(false)
    }
  }

  return (
    <section className="space-y-4">
      <div className="rounded-lg border bg-card p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h1 className="text-xl font-semibold">{t('alliancePap.title')}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{t('alliancePap.subtitle')}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => setImportOpen(true)}>
              {t('alliancePap.actions.import')}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleFetch()}
              isDisabled={fetching}
            >
              {fetching ? t('alliancePap.messages.fetching') : t('alliancePap.actions.fetch')}
            </Button>
            <Button type="button" onClick={() => void handleSettle()} isDisabled={settling}>
              {settling ? t('alliancePap.messages.settling') : t('alliancePap.actions.settle')}
            </Button>
          </div>
        </div>
      </div>

      <div className="rounded-lg border bg-card p-4">
        <div className="flex flex-wrap items-center gap-3">
          <label className="space-y-2">
            <span className="text-sm text-muted-foreground">{t('alliancePap.filters.month')}</span>
            <Input
              type="month"
              value={month}
              onChange={(event) => {
                setMonth(event.target.value)
                setPage(1)
              }}
            />
          </label>
        </div>
      </div>

      <DataTable
        variant="ledger"
        ariaLabel={t('alliancePap.table.title')}
        data={rows}
        getRowId={(row) => String(row.id)}
        loading={loading}
        error={error}
        loadingText={t('alliancePap.messages.loading')}
        emptyText={t('common.empty')}
        onRetry={loadData}
        columns={[
          { id: 'index', header: '#', cell: ({ row }) => (page - 1) * pageSize + row.index + 1 },
          {
            id: 'mainCharacter',
            header: t('alliancePap.columns.mainCharacter'),
            cell: ({ row: { original: row } }) => (
              <div className="font-medium">{row.main_character}</div>
            ),
          },
          {
            id: 'monthlyPap',
            header: t('alliancePap.columns.monthlyPap'),
            cell: ({ row: { original: row } }) => row.total_pap,
          },
          {
            id: 'yearlyPap',
            header: t('alliancePap.columns.yearlyPap'),
            cell: ({ row: { original: row } }) => row.yearly_total_pap,
          },
          {
            id: 'corpMonthlyRank',
            header: t('alliancePap.columns.corpMonthlyRank'),
            cell: ({ row: { original: row } }) => (
              <>
                <span className="font-medium text-success">#{row.monthly_rank}</span>
                <span className="text-xs text-muted-foreground"> / {row.total_in_corp}</span>
              </>
            ),
          },
          {
            id: 'allianceMonthlyRank',
            header: t('alliancePap.columns.allianceMonthlyRank'),
            cell: ({ row: { original: row } }) => (
              <>
                <span className="font-medium text-warning">#{row.global_monthly_rank}</span>
                <span className="text-xs text-muted-foreground"> / {row.total_global}</span>
              </>
            ),
          },
          {
            id: 'corpYearlyRank',
            header: t('alliancePap.columns.corpYearlyRank'),
            cell: ({ row: { original: row } }) => (
              <span className="font-medium text-primary">#{row.yearly_rank}</span>
            ),
          },
          {
            id: 'allianceYearlyRank',
            header: t('alliancePap.columns.allianceYearlyRank'),
            cell: ({ row: { original: row } }) => (
              <span className="font-medium text-info">#{row.global_yearly_rank}</span>
            ),
          },
          {
            id: 'calculatedAt',
            header: t('alliancePap.columns.calculatedAt'),
            cell: ({ row: { original: row } }) => formatDateTime(row.calculated_at),
          },
          {
            id: 'status',
            header: t('alliancePap.columns.status'),
            cell: ({ row: { original: row } }) => (
              <Badge
                className={
                  row.is_archived
                    ? 'bg-muted text-muted-foreground'
                    : 'bg-success/10 text-success-foreground'
                }
              >
                {row.is_archived
                  ? t('alliancePap.status.archived')
                  : t('alliancePap.status.current')}
              </Badge>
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
      <FormDialog
        open={importOpen}
        title={t('alliancePap.import.title')}
        onClose={() => setImportOpen(false)}
        closeLabel={t('common.close')}
        widthClass="w-full sm:max-w-2xl"
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setImportOpen(false)}
              isDisabled={importSaving}
            >
              {t('common.cancel')}
            </Button>
            <Button type="button" onClick={() => void handleImport()} isDisabled={importSaving}>
              {importSaving ? t('alliancePap.messages.importing') : t('common.confirm')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">{t('alliancePap.import.hint')}</p>
          <Textarea
            className="min-h-56"
            value={importDraft.content}
            onChange={(event) => setImportDraft({ content: event.target.value })}
            placeholder={t('alliancePap.import.placeholder')}
          />
        </div>
      </FormDialog>
    </section>
  )
}

function parseImportRows(content: string): AlliancePAPImportInfo[] {
  return content
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => {
      const parts = line.split(/[,\t]/).map((part) => part.trim())
      return {
        primary_character_name: parts[0] ?? '',
        monthly_pap: Number(parts[1] ?? 0),
        calculated_at: parts[2] ?? '',
      }
    })
    .filter((item) => item.primary_character_name !== '' && item.calculated_at !== '')
}
