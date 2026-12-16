import { Badge } from '@/components/ui/badge'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { listMyEveCharacters } from '@/api/generated/client'
import { listPersonalSkillPlans, listSkillPlans } from '@/api/generated/client'
import {
  getSkillPlanCheckPlanSelection,
  getSkillPlanCheckSelection,
  runSkillPlanCompletionCheck,
  saveSkillPlanCheckPlanSelection,
  saveSkillPlanCheckSelection,
} from '@/api/generated/client'
import { unwrapContract } from '@/api/response'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { useI18n } from '@/i18n'
import { usePreferenceStore } from '@/stores'
import type { EveCharacter } from '@/types/api/auth'
import type {
  SkillPlanCheckResult as CompletionCheckResult,
  SkillPlanCompletionCharacter as CompletionCharacter,
  SkillPlanRecord as SkillPlanListItem,
} from '@/api/generated/client'
import { FormDialog } from '@/components/ui/form-dialog'
import { Input } from '@/components/ui/input'
import { BusinessPager } from './info-business-pager'
import { getErrorMessage } from './shop-page-utils'

function scopeLabel(t: ReturnType<typeof useI18n>['t'], scope: 'corp' | 'personal') {
  return scope === 'corp' ? t('skillPlan.scope.corp') : t('skillPlan.scope.personal')
}

function planLabel(t: ReturnType<typeof useI18n>['t'], plan: SkillPlanListItem) {
  return t('skillPlanCheck.planOptionLabel', {
    scope: scopeLabel(t, plan.plan_scope),
    title: plan.title,
  })
}

function copyToClipboard(text: string) {
  if (navigator.clipboard?.writeText) {
    return navigator.clipboard.writeText(text)
  }

  return Promise.reject(new Error('clipboard unavailable'))
}

async function collectPlans(fetchPage: typeof listSkillPlans, currentRequest: () => boolean) {
  const plans = new Map<number, SkillPlanListItem>()
  for (let current = 1; currentRequest(); current++) {
    const page = await unwrapContract(
      fetchPage({ current, size: 200 }),
      'fetch skill plan list failed'
    )
    const previous = plans.size
    for (const plan of page.list ?? []) plans.set(plan.id, plan)
    if (plans.size >= page.total) break
    // A truncated/repeated response is not proof that the missing selections expired.
    if (previous === plans.size) throw new Error()
  }
  return [...plans.values()]
}

export function SkillPlanCompletionCheckPage() {
  const { t } = useI18n()
  const locale = usePreferenceStore((state) => state.locale)
  const language = locale.startsWith('zh') ? 'zh' : 'en'

  const [loading, setLoading] = useState(true)
  const sequence = useRef(0)
  const [ready, setReady] = useState(false)
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [characters, setCharacters] = useState<EveCharacter[]>([])
  const [selectedCharacterIds, setSelectedCharacterIds] = useState<number[]>([])
  const [draftCharacterIds, setDraftCharacterIds] = useState<number[]>([])
  const [allPlans, setAllPlans] = useState<SkillPlanListItem[]>([])
  const [selectedPlanIds, setSelectedPlanIds] = useState<number[]>([])
  const [draftPlanIds, setDraftPlanIds] = useState<number[]>([])
  const [result, setResult] = useState<CompletionCheckResult | null>(null)
  const [characterDialogOpen, setCharacterDialogOpen] = useState(false)
  const [planDialogOpen, setPlanDialogOpen] = useState(false)

  const selectedCharacters = useMemo(
    () => characters.filter((character) => selectedCharacterIds.includes(character.character_id)),
    [characters, selectedCharacterIds]
  )
  const selectedPlans = useMemo(
    () => allPlans.filter((plan) => selectedPlanIds.includes(plan.id)),
    [allPlans, selectedPlanIds]
  )

  const loadAll = useCallback(async () => {
    const id = ++sequence.current
    const currentRequest = () => id === sequence.current
    setReady(false)
    setLoading(true)
    setError(null)
    try {
      const [characterList, corpPlans, personalPlans, savedSelection, savedPlanSelection] =
        await Promise.all([
          unwrapContract(listMyEveCharacters(), 'fetch characters failed').then(
            (data) => data ?? []
          ),
          collectPlans(listSkillPlans, currentRequest),
          collectPlans(listPersonalSkillPlans, currentRequest),
          unwrapContract(getSkillPlanCheckSelection(), 'fetch skill plan selection failed'),
          unwrapContract(
            getSkillPlanCheckPlanSelection(),
            'fetch skill plan plan selection failed'
          ),
        ])

      if (!currentRequest()) return
      const nextPlans = [...corpPlans, ...personalPlans].filter((plan) => !plan.disabled)
      const savedIds = savedPlanSelection.plan_ids ?? []
      setReady(true)
      setCharacters(characterList ?? [])
      setAllPlans(nextPlans)
      setSelectedCharacterIds(savedSelection.character_ids ?? [])
      setDraftCharacterIds(savedSelection.character_ids ?? [])
      setSelectedPlanIds(savedIds)
      setDraftPlanIds(savedIds)
      setResult(null)
    } catch {
      if (currentRequest()) setError(t('httpMsg.requestFailed'))
    } finally {
      if (currentRequest()) setLoading(false)
    }
  }, [t])

  useEffect(() => {
    const generation = sequence
    const timer = window.setTimeout(() => {
      void loadAll()
    }, 0)
    return () => {
      generation.current++
      window.clearTimeout(timer)
    }
  }, [loadAll])

  const openCharacterDialog = () => {
    setDraftCharacterIds(selectedCharacterIds)
    setCharacterDialogOpen(true)
  }

  const openPlanDialog = () => {
    setSearch('')
    setPage(1)
    setDraftPlanIds(selectedPlanIds)
    setPlanDialogOpen(true)
  }

  const saveCharacters = async () => {
    setError(null)
    try {
      const saved = await unwrapContract(
        saveSkillPlanCheckSelection({ character_ids: draftCharacterIds }),
        'save skill plan selection failed'
      )
      setSelectedCharacterIds(saved.character_ids ?? [])
      setCharacterDialogOpen(false)
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, t('httpMsg.requestFailed')))
    }
  }

  const savePlans = async () => {
    if (!canSavePlans) return
    setError(null)
    try {
      const saved = await unwrapContract(
        saveSkillPlanCheckPlanSelection({ plan_ids: draftPlanIds }),
        'save skill plan plan selection failed'
      )
      setSelectedPlanIds(saved.plan_ids ?? [])
      setPlanDialogOpen(false)
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, t('httpMsg.requestFailed')))
    }
  }

  const runCheck = async () => {
    if (!selectedCharacterIds.length) {
      setError(t('skillPlanCheck.selectCharactersFirst'))
      return
    }

    setRunning(true)
    setError(null)
    try {
      const data = await unwrapContract(
        runSkillPlanCompletionCheck({ character_ids: selectedCharacterIds, language }),
        'run skill plan completion check failed'
      )
      setResult(data)
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, t('httpMsg.requestFailed')))
    } finally {
      setRunning(false)
    }
  }

  const copyMissingSkills = async (plan: CompletionCharacter['plans'][number]) => {
    const text = plan.missing_skills
      .map((skill) => `${skill.skill_name} ${skill.required_level}`)
      .join('\n')
    if (!text) return

    try {
      await copyToClipboard(text)
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, t('common.copyFailed')))
    }
  }

  const availableIds = new Set(allPlans.map((plan) => plan.id))
  const unavailable = selectedPlanIds.filter((id) => !availableIds.has(id))
  const canSavePlans = ready && draftPlanIds.every((id) => availableIds.has(id))
  const matches = allPlans.filter((plan) =>
    planLabel(t, plan).toLowerCase().includes(search.trim().toLowerCase())
  )
  return (
    <section className="space-y-4">
      <div className="rounded-lg border bg-card p-4">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h1 className="text-xl font-semibold">{t('skillPlanCheck.title')}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{t('skillPlanCheck.subtitle')}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" isDisabled={!ready} onClick={openPlanDialog}>
              {t('skillPlanCheck.selectPlans')}
            </Button>
            <Button
              type="button"
              variant="outline"
              isDisabled={!ready}
              onClick={openCharacterDialog}
            >
              {t('skillPlanCheck.selectCharacters')}
            </Button>
            <Button
              type="button"
              onClick={() => void runCheck()}
              isDisabled={!ready || running || !selectedCharacterIds.length}
            >
              {t('skillPlanCheck.startCheck')}
            </Button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {selectedCharacters.length ? (
            selectedCharacters.map((character) => (
              <Badge key={character.character_id} variant="muted">
                {character.character_name}
              </Badge>
            ))
          ) : (
            <p className="text-sm text-muted-foreground">
              {t('skillPlanCheck.noCharactersSelected')}
            </p>
          )}
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {ready &&
            unavailable.map((id) => <p key={id}>{t('businessList.unavailable', { id })}</p>)}
          {!ready || (unavailable.length && !selectedPlans.length) ? null : selectedPlans.length ? (
            selectedPlans.map((plan) => (
              <Badge key={plan.id} variant="muted">
                {planLabel(t, plan)}
              </Badge>
            ))
          ) : (
            <p className="text-sm text-muted-foreground">{t('skillPlanCheck.noPlansSelected')}</p>
          )}
        </div>
      </div>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {!ready && !loading && (
        <Button onPress={() => void loadAll()}>{t('businessList.retry')}</Button>
      )}
      {loading ? (
        <p className="text-sm text-muted-foreground">{t('businessList.verifying')}</p>
      ) : null}

      <div className="rounded-lg border bg-card p-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">{t('skillPlanCheck.resultTitle')}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {t('skillPlanCheck.resultSubtitle')}
            </p>
          </div>
          <Badge variant="muted">
            {t('skillPlanCheck.planCount', { count: result?.plan_count ?? 0 })}
          </Badge>
        </div>

        <div className="mt-4 space-y-4">
          {result?.characters?.length ? (
            result.characters.map((character) => (
              <details
                key={character.character_id}
                className="rounded-lg border bg-background p-3"
                open
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
                  <div>
                    <div className="font-medium">{character.character_name}</div>
                    <div className="text-xs text-muted-foreground">
                      {t('skillPlanCheck.characterSummary', {
                        completed: character.completed_plans,
                        total: character.total_plans,
                      })}
                    </div>
                  </div>
                  <Badge variant="muted">
                    {character.completed_plans}/{character.total_plans}
                  </Badge>
                </summary>

                <div className="mt-3 space-y-3">
                  {character.plans.map((plan) => (
                    <details key={plan.plan_id} className="rounded-lg border bg-card p-3">
                      <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-medium">{plan.plan_title}</div>
                          {plan.plan_description ? (
                            <div className="mt-1 text-xs text-muted-foreground">
                              {plan.plan_description}
                            </div>
                          ) : null}
                        </div>
                        <Badge variant={plan.fully_satisfied ? 'success' : 'destructive'}>
                          {plan.fully_satisfied
                            ? t('skillPlanCheck.planCompleted')
                            : t('skillPlanCheck.planIncomplete')}
                        </Badge>
                      </summary>

                      <div className="mt-3 space-y-3">
                        <div className="text-sm text-muted-foreground">
                          {plan.fully_satisfied
                            ? t('skillPlanCheck.planCompleteSummary')
                            : t('skillPlanCheck.planIncompleteSummary', {
                                matched: plan.matched_skills,
                                total: plan.total_skills,
                              })}
                        </div>
                        <div className="text-sm">
                          {t('skillPlanCheck.requiredVsCurrent', {
                            required: plan.total_skills,
                            current: plan.matched_skills,
                          })}
                        </div>
                        {plan.missing_skills.length ? (
                          <div className="rounded-lg border p-3">
                            <div className="flex items-center justify-between gap-3">
                              <div className="font-medium">
                                {t('skillPlanCheck.missingSkillsTitle')}
                              </div>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => void copyMissingSkills(plan)}
                              >
                                {t('skillPlanCheck.copyMissingSkills')}
                              </Button>
                            </div>
                            <ul className="mt-3 space-y-2 text-sm">
                              {plan.missing_skills.map((skill) => (
                                <li
                                  key={`${plan.plan_id}-${skill.skill_type_id}`}
                                  className="flex items-center justify-between gap-3"
                                >
                                  <span>{skill.skill_name}</span>
                                  <span className="text-muted-foreground">
                                    {t('skillPlanCheck.requiredVsCurrent', {
                                      required: skill.required_level,
                                      current: skill.current_level,
                                    })}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        ) : null}
                      </div>
                    </details>
                  ))}
                </div>
              </details>
            ))
          ) : (
            <p className="text-sm text-muted-foreground">{t('skillPlanCheck.emptyResult')}</p>
          )}
        </div>
      </div>

      <FormDialog
        open={characterDialogOpen}
        title={t('skillPlanCheck.selectCharacters')}
        closeLabel={t('common.close')}
        onClose={() => setCharacterDialogOpen(false)}
        footer={
          <>
            <Button type="button" variant="outline" onClick={() => setCharacterDialogOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="button" onClick={() => void saveCharacters()}>
              {t('common.confirm')}
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          {characters.map((character) => (
            <label
              key={character.character_id}
              className="flex cursor-pointer items-center gap-3 rounded-lg border p-3"
            >
              <Checkbox
                isSelected={draftCharacterIds.includes(character.character_id)}
                onChange={(selected) => {
                  setDraftCharacterIds((current) =>
                    selected === true
                      ? [...current, character.character_id]
                      : current.filter((id) => id !== character.character_id)
                  )
                }}
              />
              <span>{character.character_name}</span>
            </label>
          ))}
          {!characters.length ? (
            <p className="text-sm text-muted-foreground">
              {t('skillPlanCheck.noAvailableCharacters')}
            </p>
          ) : null}
        </div>
      </FormDialog>

      <FormDialog
        open={planDialogOpen}
        title={t('skillPlanCheck.selectPlans')}
        closeLabel={t('common.close')}
        onClose={() => setPlanDialogOpen(false)}
        footer={
          <>
            <Button type="button" variant="outline" onClick={() => setPlanDialogOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="button" isDisabled={!canSavePlans} onClick={() => void savePlans()}>
              {t('common.confirm')}
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          <Input
            aria-label={t('common.search')}
            placeholder={t('common.search')}
            value={search}
            onChange={(event) => {
              setSearch(event.target.value)
              setPage(1)
            }}
          />
          {[
            ...unavailable.map((id) => ({ id, label: t('businessList.unavailable', { id }) })),
            ...matches
              .slice((page - 1) * 20, page * 20)
              .map((plan) => ({ id: plan.id, label: planLabel(t, plan) })),
          ].map(({ id, label }) => (
            <Checkbox
              key={id}
              className="h-auto w-full cursor-pointer justify-start gap-3 rounded-lg p-3 wrap-anywhere [&_[data-slot=checkbox-indicator]]:size-4 [&_[data-slot=checkbox-indicator]]:shrink-0 [&_[data-slot=checkbox-indicator]]:border"
              isSelected={draftPlanIds.includes(id)}
              onChange={(checked) =>
                setDraftPlanIds((ids) =>
                  checked ? [...ids, id] : ids.filter((value) => value !== id)
                )
              }
            >
              {label}
            </Checkbox>
          ))}
          <BusinessPager
            label={t('skillPlanCheck.selectPlans')}
            page={page}
            size={20}
            total={matches.length}
            onPage={setPage}
          />
          {!!allPlans.length && !matches.length && <p>{t('businessList.noMatch')}</p>}
          {!allPlans.length ? (
            <p className="text-sm text-muted-foreground">{t('skillPlanCheck.noAvailablePlans')}</p>
          ) : null}
        </div>
      </FormDialog>
    </section>
  )
}
