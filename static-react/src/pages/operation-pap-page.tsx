import { TablePagination } from '@/components/ui/table-pagination'
import { PageHeader, PageSection, FilterBar } from '@/components/ui/page-layout'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'

import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from '@/components/ui/table'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  getMyAlliancePAP,
  getMyPapLogs,
  type FleetAlliancePAPRecord,
  type FleetAlliancePAPSummary,
  type FleetPapLogDetail,
} from '@/api/generated/client'
import { unwrapContract } from '@/api/response'
import { Button } from '@/components/ui/button'
import { useI18n } from '@/i18n'
import { formatDateTime, getErrorMessage } from './shop-page-utils'

type ActiveTab = 'corporation' | 'alliance'

function importanceVariant(value: string) {
  switch (value) {
    case 'cta':
      return 'warning'
    case 'strat_op':
      return 'success'
    default:
      return 'muted'
  }
}

function levelVariant(value: string) {
  switch (value) {
    case 'cta':
      return 'warning'
    case 'strat_op':
      return 'success'
    default:
      return 'muted'
  }
}

function currentMonthValue() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

export function OperationPapPage() {
  const { t } = useI18n()
  const [activeTab, setActiveTab] = useState<ActiveTab>('corporation')
  const [loading, setLoading] = useState(true)
  const [allianceLoading, setAllianceLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [papLogs, setPapLogs] = useState<FleetPapLogDetail[]>([])
  const [papPage, setPapPage] = useState(1)
  const [papPageSize, setPapPageSize] = useState(50)
  const [allianceMonth, setAllianceMonth] = useState(currentMonthValue())
  const [allianceSummary, setAllianceSummary] = useState<FleetAlliancePAPSummary>(null)
  const [allianceFleets, setAllianceFleets] = useState<FleetAlliancePAPRecord[]>([])
  const [alliancePage, setAlliancePage] = useState(1)
  const [alliancePageSize, setAlliancePageSize] = useState(50)

  const pagedPapLogs = useMemo(
    () => papLogs.slice((papPage - 1) * papPageSize, (papPage - 1) * papPageSize + papPageSize),
    [papLogs, papPage, papPageSize]
  )
  const pagedAllianceFleets = useMemo(
    () =>
      allianceFleets.slice(
        (alliancePage - 1) * alliancePageSize,
        (alliancePage - 1) * alliancePageSize + alliancePageSize
      ),
    [allianceFleets, alliancePage, alliancePageSize]
  )

  const loadPapLogs = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const logs = await unwrapContract(getMyPapLogs(), 'fetch my pap logs failed').then(
        (data) => data ?? []
      )
      setPapLogs(logs ?? [])
      setPapPage(1)
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, t('httpMsg.requestFailed')))
      setPapLogs([])
    } finally {
      setLoading(false)
    }
  }, [t])

  const loadAlliancePAP = useCallback(async () => {
    setAllianceLoading(true)
    setError(null)
    try {
      const [year, month] = allianceMonth.split('-').map((value) => Number(value))
      const response = await unwrapContract(
        getMyAlliancePAP({ year, month }),
        'fetch alliance pap failed'
      )
      setAllianceSummary(response.summary ?? null)
      setAllianceFleets(response.fleets ?? [])
      setAlliancePage(1)
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, t('httpMsg.requestFailed')))
      setAllianceSummary(null)
      setAllianceFleets([])
    } finally {
      setAllianceLoading(false)
    }
  }, [allianceMonth, t])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadPapLogs()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [loadPapLogs])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadAlliancePAP()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [loadAlliancePAP])

  const importanceLabel = (value: string) => {
    const key = `fleet.pap.importance.${value}`
    const translated = t(key)
    return translated === key ? value : translated
  }

  return (
    <section className="space-y-4">
      <Tabs
        selectedKey={activeTab}
        onSelectionChange={(key) => setActiveTab(key as typeof activeTab)}
        className="min-w-0 gap-4"
      >
        <TabsList
          variant="line"
          aria-label={t('fleet.pap.myTitle')}
          className="max-w-full flex-wrap justify-start group-data-horizontal/tabs:h-auto"
        >
          <TabsTrigger id="corporation">{t('fleet.pap.myTitle')}</TabsTrigger>
          <TabsTrigger id="alliance">{t('fleet.pap.allianceCard')}</TabsTrigger>
        </TabsList>
        <TabsContent key={activeTab} id={activeTab} className="min-w-0 space-y-4">
          {error ? <p className="text-sm text-destructive">{error}</p> : null}

          {activeTab === 'corporation' ? (
            <PageSection>
              <PageHeader
                title={t('fleet.pap.myTitle')}
                description={t('fleet.pap.participations')}
                actions={
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void loadPapLogs()}
                    isDisabled={loading}
                  >
                    {t('common.refresh')}
                  </Button>
                }
              />

              <div className="mt-4 flex gap-6">
                <div className="text-center">
                  <div className="text-2xl font-bold text-primary">
                    {papLogs.reduce((sum, row) => sum + row.pap_count, 0)}
                  </div>
                  <div className="text-xs text-muted-foreground">{t('fleet.pap.totalPap')}</div>
                </div>
                <div className="text-center">
                  <div className="text-2xl font-bold text-success">{papLogs.length}</div>
                  <div className="text-xs text-muted-foreground">
                    {t('fleet.pap.participations')}
                  </div>
                </div>
              </div>

              <div className="mt-4 overflow-x-auto">
                <Table className="min-w-full text-sm">
                  <TableHeader>
                    <TableRow className="border-b bg-muted/40 text-left">
                      <TableHead className="px-3 py-2">{t('fleet.pap.operation')}</TableHead>
                      <TableHead className="px-3 py-2">{t('fleet.pap.level')}</TableHead>
                      <TableHead className="px-3 py-2">{t('fleet.pap.character')}</TableHead>
                      <TableHead className="px-3 py-2">{t('fleet.pap.ship')}</TableHead>
                      <TableHead className="px-3 py-2">{t('fleet.pap.count')}</TableHead>
                      <TableHead className="px-3 py-2">{t('fleet.pap.fc')}</TableHead>
                      <TableHead className="px-3 py-2">{t('fleet.pap.issuedAt')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {pagedPapLogs.map((row) => (
                      <TableRow key={row.id} className="border-b">
                        <TableCell className="px-3 py-2">{row.fleet_title || '-'}</TableCell>
                        <TableCell className="px-3 py-2">
                          <Badge variant={importanceVariant(row.fleet_importance)}>
                            {importanceLabel(row.fleet_importance)}
                          </Badge>
                        </TableCell>
                        <TableCell className="px-3 py-2">
                          {row.character_name || row.character_id}
                        </TableCell>
                        <TableCell className="px-3 py-2">{row.ship_type_id ?? '-'}</TableCell>
                        <TableCell className="px-3 py-2">
                          <Badge variant="success">+{row.pap_count}</Badge>
                        </TableCell>
                        <TableCell className="px-3 py-2">
                          {row.fc_character_name || row.issued_by}
                        </TableCell>
                        <TableCell className="px-3 py-2">{formatDateTime(row.issued_at)}</TableCell>
                      </TableRow>
                    ))}
                    {!loading && papLogs.length === 0 ? (
                      <TableRow>
                        <TableCell
                          className="px-3 py-6 text-center text-muted-foreground"
                          colSpan={7}
                        >
                          {t('fleet.pap.empty')}
                        </TableCell>
                      </TableRow>
                    ) : null}
                  </TableBody>
                </Table>
              </div>

              <div className="mt-4">
                <TablePagination
                  page={papPage}
                  pageSize={papPageSize}
                  total={papLogs.length}
                  loading={loading}
                  hasNextPage={pagedPapLogs.length >= papPageSize}
                  onPageChange={setPapPage}
                  pageSizeOptions={[50, 100, 200]}
                  onPageSizeChange={(size) => {
                    setPapPageSize(size)
                    setPapPage(1)
                  }}
                />
              </div>
            </PageSection>
          ) : (
            <PageSection>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <FilterBar>
                  <h2 className="text-base font-semibold">{t('fleet.pap.allianceCard')}</h2>
                  <Input
                    type="month"
                    value={allianceMonth}
                    onChange={(event) => setAllianceMonth(event.target.value)}
                  />
                </FilterBar>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void loadAlliancePAP()}
                  isDisabled={allianceLoading}
                >
                  {t('common.refresh')}
                </Button>
              </div>

              {allianceSummary ? (
                <div className="mt-4 grid gap-3 md:grid-cols-3 xl:grid-cols-6">
                  <div className="rounded-lg border p-3">
                    <div className="text-xs text-muted-foreground">
                      {t('fleet.pap.allianceMonthly')}
                    </div>
                    <div className="mt-1 text-xl font-semibold text-primary">
                      {allianceSummary.total_pap}
                    </div>
                  </div>
                  <div className="rounded-lg border p-3">
                    <div className="text-xs text-muted-foreground">
                      {t('fleet.pap.allianceYearly')}
                    </div>
                    <div className="mt-1 text-xl font-semibold text-info">
                      {allianceSummary.yearly_total_pap}
                    </div>
                  </div>
                  <div className="rounded-lg border p-3">
                    <div className="text-xs text-muted-foreground">
                      {t('fleet.pap.allianceCorpMonthRank')}
                    </div>
                    <div className="mt-1 text-xl font-semibold text-success">
                      #{allianceSummary.monthly_rank}/{allianceSummary.total_in_corp}
                    </div>
                  </div>
                  <div className="rounded-lg border p-3">
                    <div className="text-xs text-muted-foreground">
                      {t('fleet.pap.allianceGlobalMonthRank')}
                    </div>
                    <div className="mt-1 text-xl font-semibold text-warning">
                      #{allianceSummary.global_monthly_rank}/{allianceSummary.total_global}
                    </div>
                  </div>
                  <div className="rounded-lg border p-3">
                    <div className="text-xs text-muted-foreground">
                      {t('fleet.pap.allianceCorpYearRank')}
                    </div>
                    <div className="mt-1 text-xl font-semibold text-primary">
                      #{allianceSummary.yearly_rank}
                    </div>
                  </div>
                  <div className="rounded-lg border p-3">
                    <div className="text-xs text-muted-foreground">
                      {t('fleet.pap.allianceLastCalc')}
                    </div>
                    <div className="mt-1 text-sm font-medium">
                      {formatDateTime(allianceSummary.calculated_at)}
                    </div>
                  </div>
                </div>
              ) : null}

              <div className="mt-4 overflow-x-auto">
                <Table className="min-w-full text-sm">
                  <TableHeader>
                    <TableRow className="border-b bg-muted/40 text-left">
                      <TableHead className="px-3 py-2">
                        {t('fleet.pap.allianceOperationName')}
                      </TableHead>
                      <TableHead className="px-3 py-2">{t('fleet.pap.character')}</TableHead>
                      <TableHead className="px-3 py-2">{t('fleet.pap.level')}</TableHead>
                      <TableHead className="px-3 py-2">{t('fleet.pap.count')}</TableHead>
                      <TableHead className="px-3 py-2">{t('fleet.pap.ship')}</TableHead>
                      <TableHead className="px-3 py-2">
                        {t('fleet.pap.allianceStartTime')}
                      </TableHead>
                      <TableHead className="px-3 py-2">{t('fleet.pap.allianceEndTime')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {pagedAllianceFleets.map((row) => (
                      <TableRow key={row.id} className="border-b">
                        <TableCell className="px-3 py-2">{row.title}</TableCell>
                        <TableCell className="px-3 py-2">{row.character_name}</TableCell>
                        <TableCell className="px-3 py-2">
                          <Badge variant={levelVariant(row.level)}>{row.level}</Badge>
                        </TableCell>
                        <TableCell className="px-3 py-2">
                          <Badge variant="success">{row.pap}</Badge>
                        </TableCell>
                        <TableCell className="px-3 py-2">
                          {row.ship_type_name}
                          <span className="ml-1 text-xs text-muted-foreground">
                            ({row.ship_group_name})
                          </span>
                        </TableCell>
                        <TableCell className="px-3 py-2">{formatDateTime(row.start_at)}</TableCell>
                        <TableCell className="px-3 py-2">
                          {row.end_at ? formatDateTime(row.end_at) : '-'}
                        </TableCell>
                      </TableRow>
                    ))}
                    {!allianceLoading && allianceFleets.length === 0 ? (
                      <TableRow>
                        <TableCell
                          className="px-3 py-6 text-center text-muted-foreground"
                          colSpan={7}
                        >
                          {t('fleet.pap.allianceEmpty')}
                        </TableCell>
                      </TableRow>
                    ) : null}
                  </TableBody>
                </Table>
              </div>

              <div className="mt-4">
                <TablePagination
                  page={alliancePage}
                  pageSize={alliancePageSize}
                  total={allianceFleets.length}
                  loading={allianceLoading}
                  hasNextPage={pagedAllianceFleets.length >= alliancePageSize}
                  onPageChange={setAlliancePage}
                  pageSizeOptions={[50, 100, 200]}
                  onPageSizeChange={(size) => {
                    setAlliancePageSize(size)
                    setAlliancePage(1)
                  }}
                />
              </div>
            </PageSection>
          )}
        </TabsContent>
      </Tabs>
    </section>
  )
}
