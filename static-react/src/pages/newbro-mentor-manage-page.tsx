import { BusinessPager } from './info-business-pager'
import { useBusinessPage } from '@/hooks/use-business-page'
import { useCallback, useState } from 'react'
import {
  adminListMentorRelationships,
  adminListMentorRewardDistributions,
  adminGetMentorRewardStages,
  adminRevokeMentorRelationship,
  adminProcessMentorRewards,
} from '@/api/generated/client'
import { unwrapContract } from '@/api/response'
import { Button } from '@/components/ui/button'
import { useI18n } from '@/i18n'
import { formatDateTime, formatNumber, getErrorMessage } from '@/pages/newbro-page-utils'
export function NewbroMentorManagePage() {
  const { t } = useI18n()
  const [error, setError] = useState<string | null>(null)
  const [revokeId, setRevokeId] = useState<number | null>(null)
  const [processingRewards, setProcessingRewards] = useState(false)
  const stagesRequest = useCallback(
    () => unwrapContract(adminGetMentorRewardStages(), 'fetch admin mentor reward stages failed'),
    []
  )
  const stageList = useBusinessPage(stagesRequest)
  const stages = stageList.data ?? []
  const loading = stageList.loading
  const [relationshipsPage, setRelationshipsPage] = useState(1)
  const relationshipsRequest = useCallback(
    () =>
      unwrapContract(
        adminListMentorRelationships({ current: relationshipsPage, size: 20 }),
        'fetch relationships failed'
      ),
    [relationshipsPage]
  )
  const relationshipsList = useBusinessPage(relationshipsRequest)
  const relationships = relationshipsList.data?.list ?? []
  const [rewardsPage, setRewardsPage] = useState(1)
  const rewardsRequest = useCallback(
    () =>
      unwrapContract(
        adminListMentorRewardDistributions({ current: rewardsPage, size: 20 }),
        'fetch rewards failed'
      ),
    [rewardsPage]
  )
  const rewardsList = useBusinessPage(rewardsRequest)
  const rewards = rewardsList.data?.list ?? []
  const refresh = () => {
    relationshipsList.retry()
    rewardsList.retry()
    stageList.retry()
  }
  const handleRevoke = async (relationshipId: number) => {
    setRevokeId(relationshipId)
    try {
      await unwrapContract(
        adminRevokeMentorRelationship({ relationship_id: relationshipId }),
        'revoke mentor relationship failed'
      )
      refresh()
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, t('newbroMentorManage.messages.revokeFailed')))
    } finally {
      setRevokeId(null)
    }
  }

  const handleProcessRewards = async () => {
    setProcessingRewards(true)
    try {
      await unwrapContract(adminProcessMentorRewards(), 'run mentor reward processing failed')
      refresh()
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, t('newbroMentorManage.messages.processFailed')))
    } finally {
      setProcessingRewards(false)
    }
  }

  return (
    <section className="space-y-4">
      <div className="rounded-lg border bg-card p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h1 className="text-xl font-semibold">{t('newbroMentorManage.title')}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{t('newbroMentorManage.subtitle')}</p>
          </div>
          <Button type="button" variant="outline" onClick={refresh}>
            {t('common.refresh')}
          </Button>
        </div>
      </div>

      {stageList.failed && <p role="alert">{t('newbroMentorManage.messages.loadFailed')}</p>}
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {loading ? (
        <p className="text-sm text-muted-foreground">{t('newbroMentorManage.loading')}</p>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[1fr_0.9fr]">
        <div className="space-y-4">
          <div className="rounded-lg border bg-card p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">
                {t('newbroMentorManage.relationshipsSection')}
              </h2>
              <span className="text-sm text-muted-foreground">
                {formatNumber(relationshipsList.data?.total ?? 0)}
              </span>
            </div>
            <div className="mt-4 space-y-3">
              {relationships.map((relationship) => (
                <div key={relationship.id} className="rounded-md border p-4">
                  <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                    <div>
                      <div className="font-medium">{relationship.mentee_character_name}</div>
                      <div className="text-sm text-muted-foreground">
                        {relationship.mentor_character_name}
                      </div>
                      <div className="text-sm text-muted-foreground">
                        {t('newbroMentorManage.appliedAt')}:{' '}
                        {formatDateTime(relationship.applied_at)}
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="destructive"
                      isDisabled={revokeId === relationship.id}
                      onClick={() => void handleRevoke(relationship.id)}
                    >
                      {revokeId === relationship.id
                        ? t('newbroMentorManage.revoking')
                        : t('newbroMentorManage.revoke')}
                    </Button>
                  </div>
                </div>
              ))}
              {relationshipsList.data && relationships.length === 0 ? (
                <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
                  {t('newbroMentorManage.noRelationships')}
                </p>
              ) : null}
              {relationshipsList.loading && <p>{t('newbroMentorManage.loading')}</p>}
              {relationshipsList.failed && (
                <p role="alert">
                  {t('newbroMentorManage.messages.loadFailed')}
                  <Button onPress={relationshipsList.retry}>{t('businessList.retry')}</Button>
                </p>
              )}
              <BusinessPager
                label={t('newbroMentorManage.relationshipsSection')}
                page={relationshipsPage}
                size={20}
                total={relationshipsList.data?.total ?? 0}
                disabled={relationshipsList.loading}
                onPage={setRelationshipsPage}
              />
            </div>
          </div>

          <div className="rounded-lg border bg-card p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">{t('newbroMentorManage.rewardsSection')}</h2>
              <span className="text-sm text-muted-foreground">
                {formatNumber(rewardsList.data?.total ?? 0)}
              </span>
            </div>
            <div className="mt-4 space-y-3">
              {rewards.map((item) => (
                <div key={item.id} className="rounded-md border p-4 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <div className="font-medium">{item.mentor_character_name}</div>
                    <div>{formatNumber(item.reward_amount)}</div>
                  </div>
                  <div className="mt-1 text-muted-foreground">
                    {t('newbroMentorManage.rewardMeta', {
                      distributedAt: formatDateTime(item.distributed_at),
                    })}
                  </div>
                </div>
              ))}
              {rewardsList.data && rewards.length === 0 ? (
                <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
                  {t('newbroMentorManage.noRewards')}
                </p>
              ) : null}
              {rewardsList.loading && <p>{t('newbroMentorManage.loading')}</p>}
              {rewardsList.failed && (
                <p role="alert">
                  {t('newbroMentorManage.messages.loadFailed')}
                  <Button onPress={rewardsList.retry}>{t('businessList.retry')}</Button>
                </p>
              )}
              <BusinessPager
                label={t('newbroMentorManage.rewardsSection')}
                page={rewardsPage}
                size={20}
                total={rewardsList.data?.total ?? 0}
                disabled={rewardsList.loading}
                onPage={setRewardsPage}
              />
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <div className="rounded-lg border bg-card p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">
                {t('newbroMentorManage.rewardStagesSection')}
              </h2>
              <span className="text-sm text-muted-foreground">{formatNumber(stages.length)}</span>
            </div>
            <div className="mt-4 space-y-3">
              {stages.map((stage) => (
                <div key={stage.id} className="rounded-md border p-4 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <div className="font-medium">{stage.name}</div>
                    <div>{formatNumber(stage.reward_amount)}</div>
                  </div>
                  <div className="mt-1 text-muted-foreground">
                    {t('newbroMentorManage.stageMeta', {
                      order: stage.stage_order,
                      threshold: stage.threshold,
                    })}
                  </div>
                </div>
              ))}
              {!loading && stages.length === 0 ? (
                <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
                  {t('newbroMentorManage.noStages')}
                </p>
              ) : null}
            </div>
            <div className="mt-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => void handleProcessRewards()}
                isDisabled={processingRewards}
              >
                {processingRewards
                  ? t('newbroMentorManage.processing')
                  : t('newbroMentorManage.processRewards')}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
