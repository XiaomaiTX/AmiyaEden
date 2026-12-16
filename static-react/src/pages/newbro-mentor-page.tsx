import { DataTable } from '@/components/ui/data-table'
import { useBusinessPage } from '@/hooks/use-business-page'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useCallback, useEffect, useState } from 'react'
import {
  acceptMentorApplication,
  listMentorApplications,
  listMentorMentees,
  getMentorDashboardRewardStages,
  getMyMentorStatus,
  rejectMentorApplication,
} from '@/api/generated/client'
import { unwrapContract } from '@/api/response'
import { Button } from '@/components/ui/button'
import { useI18n } from '@/i18n'
import { formatDateTime, formatNumber, getErrorMessage } from '@/pages/newbro-page-utils'
import type { MentorMenteeItem, MentorMyStatus, MentorRewardStage } from '@/api/generated/client'

export function NewbroMentorPage() {
  const { t } = useI18n()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<MentorMyStatus | null>(null)
  const [applications, setApplications] = useState<MentorMenteeItem[]>([])
  const [rewardStages, setRewardStages] = useState<MentorRewardStage[]>([])
  const [statusFilter, setStatusFilter] = useState<
    'active' | 'pending' | 'rejected' | 'revoked' | 'graduated' | 'all'
  >('active')
  const [actioningRelationshipId, setActioningRelationshipId] = useState<number | null>(null)
  const [menteesPage, setMenteesPage] = useState(1)
  const menteesRequest = useCallback(
    () =>
      unwrapContract(
        listMentorMentees({ current: menteesPage, size: 20, status: statusFilter }),
        'fetch mentees failed'
      ),
    [menteesPage, statusFilter]
  )
  const menteesList = useBusinessPage(menteesRequest)
  const mentees = menteesList.data?.list ?? []
  const [refreshSeed, setRefreshSeed] = useState(0)

  const loadData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [mentorStatus, applicationList, stageList] = await Promise.all([
        unwrapContract(getMyMentorStatus(), 'fetch mentor status failed'),
        unwrapContract(listMentorApplications(), 'fetch mentor applications failed'),
        unwrapContract(getMentorDashboardRewardStages(), 'fetch mentor reward stages failed'),
      ])
      setStatus(mentorStatus)
      setApplications(applicationList ?? [])

      setRewardStages(stageList ?? [])
    } catch (caughtError) {
      setStatus(null)
      setApplications([])

      setRewardStages([])
      setError(getErrorMessage(caughtError, t('newbroMentor.messages.loadFailed')))
    } finally {
      setLoading(false)
    }
  }, [t])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadData()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [loadData, refreshSeed])

  const handleApplicationAction = async (action: 'accept' | 'reject', relationshipId: number) => {
    setActioningRelationshipId(relationshipId)
    try {
      if (action === 'accept') {
        await unwrapContract(
          acceptMentorApplication({ relationship_id: relationshipId }),
          'accept mentor application failed'
        )
      } else {
        await unwrapContract(
          rejectMentorApplication({ relationship_id: relationshipId }),
          'reject mentor application failed'
        )
      }
      menteesList.retry()
      setRefreshSeed((current) => current + 1)
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, t('newbroMentor.messages.actionFailed')))
    } finally {
      setActioningRelationshipId(null)
    }
  }

  return (
    <section className="space-y-4">
      <div className="rounded-lg border bg-card p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h1 className="text-xl font-semibold">{t('newbroMentor.title')}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{t('newbroMentor.subtitle')}</p>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              menteesList.retry()
              setRefreshSeed((v) => v + 1)
            }}
          >
            {t('common.refresh')}
          </Button>
        </div>
      </div>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {loading ? (
        <p className="text-sm text-muted-foreground">{t('newbroMentor.loading')}</p>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-2">
        <div className="rounded-lg border bg-card p-5">
          <h2 className="text-base font-semibold">{t('newbroMentor.statusSection')}</h2>
          <div className="mt-4 rounded-md border p-4">
            <div className="text-sm text-muted-foreground">{t('newbroMentor.eligibility')}</div>
            <div className="mt-1 font-medium">
              {status?.is_eligible ? t('newbroMentor.eligible') : t('newbroMentor.ineligible')}
            </div>
            {!status?.is_eligible ? (
              <div className="mt-1 text-sm text-muted-foreground">
                {t('newbroMentor.disqualifiedReason', {
                  reason: status?.disqualified_reason || '-',
                })}
              </div>
            ) : null}
          </div>

          <div className="mt-4 rounded-md border p-4">
            <div className="text-sm text-muted-foreground">
              {t('newbroMentor.currentRelationship')}
            </div>
            {status?.current_relationship ? (
              <div className="mt-2 space-y-1">
                <div className="font-medium">
                  {status.current_relationship.mentor_character_name}
                </div>
                <div className="text-sm text-muted-foreground">
                  {status.current_relationship.mentor_nickname || '-'}
                </div>
                <div className="text-sm text-muted-foreground">
                  {t('newbroMentor.appliedAt')}:{' '}
                  {formatDateTime(status.current_relationship.applied_at)}
                </div>
              </div>
            ) : (
              <div className="mt-1 text-sm text-muted-foreground">
                {t('newbroMentor.noCurrentRelationship')}
              </div>
            )}
          </div>
        </div>

        <div className="rounded-lg border bg-card p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold">{t('newbroMentor.applicationsSection')}</h2>
            <span className="text-sm text-muted-foreground">
              {formatNumber(applications.length)}
            </span>
          </div>
          <div className="mt-4 space-y-3">
            {applications.map((application) => (
              <div key={application.relationship_id} className="rounded-md border p-4">
                <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                  <div>
                    <div className="font-medium">{application.mentee_character_name}</div>
                    <div className="text-sm text-muted-foreground">
                      {application.mentee_nickname || '-'}
                    </div>
                    <div className="text-sm text-muted-foreground">
                      {t('newbroMentor.appliedAt')}: {formatDateTime(application.applied_at)}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      isDisabled={actioningRelationshipId === application.relationship_id}
                      onClick={() =>
                        void handleApplicationAction('reject', application.relationship_id)
                      }
                    >
                      {t('newbroMentor.reject')}
                    </Button>
                    <Button
                      type="button"
                      isDisabled={actioningRelationshipId === application.relationship_id}
                      onClick={() =>
                        void handleApplicationAction('accept', application.relationship_id)
                      }
                    >
                      {t('newbroMentor.accept')}
                    </Button>
                  </div>
                </div>
              </div>
            ))}
            {!loading && applications.length === 0 ? (
              <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
                {t('newbroMentor.noApplications')}
              </p>
            ) : null}
          </div>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[0.9fr_1.1fr]">
        <div className="rounded-lg border bg-card p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold">{t('newbroMentor.menteesSection')}</h2>
            <Select
              selectedKey={String(statusFilter ?? '')}
              onSelectionChange={(key) =>
                ((value) => {
                  setStatusFilter(value as typeof statusFilter)
                  setMenteesPage(1)
                })(String(key))
              }
            >
              <SelectTrigger className="h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem id="active">{t('newbroMentor.status.active')}</SelectItem>
                <SelectItem id="pending">{t('newbroMentor.status.pending')}</SelectItem>
                <SelectItem id="rejected">{t('newbroMentor.status.rejected')}</SelectItem>
                <SelectItem id="revoked">{t('newbroMentor.status.revoked')}</SelectItem>
                <SelectItem id="graduated">{t('newbroMentor.status.graduated')}</SelectItem>
                <SelectItem id="all">{t('newbroMentor.status.all')}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <DataTable
            ariaLabel={t('newbroMentor.menteesSection')}
            data={mentees}
            getRowId={(row) => String(row.relationship_id)}
            loading={menteesList.loading}
            loadingText={t('newbroMentor.loading')}
            emptyText={t('newbroMentor.noMentees')}
            error={menteesList.failed ? t('newbroMentor.messages.loadFailed') : null}
            onRetry={menteesList.retry}
            pagination={
              menteesList.data
                ? {
                    page: menteesPage,
                    pageSize: 20,
                    total: menteesList.data.total,
                    onPageChange: setMenteesPage,
                  }
                : undefined
            }
            columns={[
              {
                id: 'mentee',
                header: t('newbroMentor.columns.mentee'),
                cell: ({ row: { original: mentee } }) => (
                  <>
                    <div className="font-medium">{mentee.mentee_character_name}</div>
                    <div className="text-xs text-muted-foreground">
                      {mentee.mentee_nickname || '-'}
                    </div>
                  </>
                ),
              },
              {
                id: 'status',
                header: t('newbroMentor.columns.status'),
                cell: ({ row: { original: mentee } }) => (
                  <> {t(`newbroMentor.status.${mentee.status}`)} </>
                ),
              },
              {
                id: 'sp',
                header: t('newbroMentor.columns.sp'),
                cell: ({ row: { original: mentee } }) => (
                  <div className="text-right tabular-nums">
                    {formatNumber(mentee.mentee_total_sp)}
                  </div>
                ),
              },
            ]}
          />
        </div>

        <div className="rounded-lg border bg-card p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold">{t('newbroMentor.rewardStagesSection')}</h2>
            <span className="text-sm text-muted-foreground">
              {formatNumber(rewardStages.length)}
            </span>
          </div>
          <div className="mt-4 space-y-3">
            {rewardStages.map((stage) => (
              <div key={stage.id} className="rounded-md border p-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="font-medium">
                      {t('newbroMentor.rewardStageLabel', { order: stage.stage_order })}
                    </div>
                    <div className="text-sm text-muted-foreground">{stage.name}</div>
                  </div>
                  <div className="text-sm text-muted-foreground">
                    {t('newbroMentor.rewardAmount')}: {formatNumber(stage.reward_amount)}
                  </div>
                </div>
              </div>
            ))}
            {!loading && rewardStages.length === 0 ? (
              <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
                {t('newbroMentor.noRewardStages')}
              </p>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  )
}
