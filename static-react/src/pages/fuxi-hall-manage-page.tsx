import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  refreshContributions,
  deleteHallCard,
  listHallCards,
  getHallPageConfig,
  reorderCards,
  updateHallPageConfig,
} from '@/api/generated/client'
import { unwrapContract } from '@/api/response'
import { FuxiHallMemberCard } from '@/components/fuxi-hall-member-card'
import { FuxiHallBanner } from '@/components/fuxi-hall-banner'
import { RichTextEditor } from '@/components/rich-text-editor'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { confirmAction, notifyError, notifySuccess } from '@/feedback'
import { useI18n } from '@/i18n'
import type { FuxiHallContributions, FuxiHallCard } from '@/types/api/fuxi-hall'
import type {
  HallPage as FuxiHallPageConfig,
  HallPageKey as FuxiHallPageKey,
} from '@/api/generated/client'
import { FuxiHallCardEditor } from './fuxi-hall-card-editor'
import {
  CONTRIBUTION_KEYS,
  FLOOR_CAPACITY_MAX,
  FLOOR_CAPACITY_MIN,
  FONT_SCALE_MAX,
  FONT_SCALE_MIN,
  cardToForm,
  emptyCardForm,
  normalizeOffsetDraftsForPreview,
  parseIntegerInput,
  validateBoundedInteger,
  validateFloorDrafts,
  withPreviewCard,
  type FuxiHallCardForm,
  type PageFloorDraft,
} from './fuxi-hall-manage-helpers'

type PageDraft = Omit<FuxiHallPageConfig, 'floors'> & {
  floors: PageFloorDraft[]
}

const contributionKeys = CONTRIBUTION_KEYS
const asPreview = (
  form: FuxiHallCardForm,
  pageKey: FuxiHallPageKey,
  existing?: FuxiHallCard
): FuxiHallCard => {
  const offsets = normalizeOffsetDraftsForPreview(form.contribution_offsets)
  return {
    ...existing,
    contributions: contributionKeys.reduce<FuxiHallContributions>(
      (totals, key) => {
        totals[key] =
          Math.max(
            0,
            (existing?.contributions?.[key] ?? 0) - (existing?.contribution_offsets?.[key] ?? 0)
          ) + offsets[key]
        return totals
      },
      {
        corp_pap: existing?.contributions?.corp_pap ?? 0,
        fleets: 0,
        welfare: 0,
        srp: 0,
        recruitment: 0,
        mentoring: 0,
      }
    ),
    ...form,
    font_scale: validateBoundedInteger(form.font_scale, FONT_SCALE_MIN, FONT_SCALE_MAX) ?? 14,
    contribution_offsets: offsets,
    page_key: pageKey,
    id: form.id || -1,
    main_character_id: 0,
    sort_order: 0,
    created_at: '',
    updated_at: '',
  }
}

export function FuxiHallManagePage() {
  const { t } = useI18n()
  const pageKey: FuxiHallPageKey = 'hall-of-fame'
  const [page, setPage] = useState<PageDraft | null>(null)
  const [cards, setCards] = useState<FuxiHallCard[]>([])
  const [refreshing, setRefreshing] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState<FuxiHallCardForm>(emptyCardForm)
  const [dialogOpen, setDialogOpen] = useState(false)
  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [nextPage, nextCards] = await Promise.all([
        unwrapContract(getHallPageConfig(pageKey), 'Failed to load page configuration'),
        unwrapContract(listHallCards(pageKey), 'Failed to load cards'),
      ])
      setPage(nextPage)
      setCards(nextCards)
    } catch (caught) {
      notifyError(
        caught instanceof Error
          ? caught.message.startsWith('fuxiHall.')
            ? t(caught.message)
            : caught.message
          : t('fuxiHall.manage.loadFailed')
      )
    } finally {
      setLoading(false)
    }
  }, [pageKey, t])
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [load])
  const previewCards = useMemo(() => {
    if (!dialogOpen || !form.nickname.trim()) return cards.filter((card) => card.visible)
    return withPreviewCard(
      cards,
      asPreview(
        form,
        pageKey,
        cards.find((card) => card.id === form.id)
      )
    )
  }, [cards, dialogOpen, form, pageKey])
  const savePage = async () => {
    if (!page?.title.trim()) return notifyError(t('fuxiHall.manage.titleRequired'))
    const validatedFloors = validateFloorDrafts(page.floors)
    if (!validatedFloors) return notifyError(t('fuxiHall.errors.floors'))
    setSaving(true)
    try {
      setPage(
        await unwrapContract(
          updateHallPageConfig(pageKey, {
            title: page.title.trim(),
            subtitle: page.subtitle.trim(),
            description_html: page.description_html,
            floors: validatedFloors,
          }),
          'Failed to save page configuration'
        )
      )
      notifySuccess(t('fuxiHall.manage.saveSuccess'))
    } catch (caught) {
      notifyError(
        caught instanceof Error
          ? caught.message.startsWith('fuxiHall.')
            ? t(caught.message)
            : caught.message
          : t('fuxiHall.manage.saveFailed')
      )
    } finally {
      setSaving(false)
    }
  }
  const openCreate = () => {
    setForm({ ...emptyCardForm(), floor_key: page?.floors.at(-1)?.key ?? 'first' })
    setDialogOpen(true)
  }
  const openEdit = (card: FuxiHallCard) => {
    setForm(cardToForm(card))
    setDialogOpen(true)
  }
  const removeCard = async (card: FuxiHallCard) => {
    if (
      !(await confirmAction({
        title: t('common.delete'),
        message: t('fuxiHall.manage.deleteConfirm'),
        confirmText: t('common.delete'),
        cancelText: t('common.cancel'),
      }))
    )
      return
    try {
      await unwrapContract(deleteHallCard(card.id), 'Failed to delete card')
      await load()
      notifySuccess(t('fuxiHall.manage.deleteSuccess'))
    } catch (caught) {
      notifyError(
        caught instanceof Error
          ? caught.message.startsWith('fuxiHall.')
            ? t(caught.message)
            : caught.message
          : t('fuxiHall.manage.saveFailed')
      )
    }
  }
  const move = async (index: number, delta: number) => {
    const target = index + delta
    if (target < 0 || target >= cards.length) return
    const next = [...cards]
    ;[next[index], next[target]] = [next[target], next[index]]
    setCards(next)
    try {
      await unwrapContract(
        reorderCards({ page_key: pageKey, ordered_ids: next.map((card) => card.id) }),
        'Failed to reorder cards'
      )
    } catch (caught) {
      notifyError(
        caught instanceof Error
          ? caught.message.startsWith('fuxiHall.')
            ? t(caught.message)
            : caught.message
          : t('fuxiHall.manage.sortFailed')
      )
      await load()
    }
  }
  const refresh = async () => {
    setRefreshing(true)
    try {
      await unwrapContract(refreshContributions(), 'fuxiHall.errors.refresh')
      setCards(await unwrapContract(listHallCards(pageKey), 'Failed to load cards'))
      notifySuccess(t('fuxiHall.contributions.refreshed'))
    } catch (caught) {
      notifyError(
        caught instanceof Error
          ? caught.message.startsWith('fuxiHall.')
            ? t(caught.message)
            : caught.message
          : t('fuxiHall.errors.refresh')
      )
    } finally {
      setRefreshing(false)
    }
  }
  return (
    <section className="space-y-4">
      {loading ? <p className="text-sm text-muted-foreground">{t('common.loading')}</p> : null}
      {page ? (
        <div className="grid gap-4 xl:grid-cols-2">
          <div className="space-y-4">
            <div className="rounded-lg border bg-card p-5">
              <h1 className="text-xl font-semibold">{t('fuxiHall.manage.pageConfig')}</h1>
              <div className="mt-4 space-y-4">
                <label className="block space-y-2">
                  <span className="text-sm">{t('fuxiHall.manage.pageTitle')}</span>
                  <Input
                    value={page.title}
                    onChange={(event) => setPage({ ...page, title: event.target.value })}
                  />
                </label>
                <label className="block space-y-2">
                  <span className="text-sm">{t('fuxiHall.manage.pageSubtitle')}</span>
                  <Input
                    value={page.subtitle}
                    onChange={(event) => setPage({ ...page, subtitle: event.target.value })}
                  />
                </label>
                <div>
                  <span className="text-sm">{t('fuxiHall.manage.pageDescription')}</span>
                  <div className="mt-2">
                    <RichTextEditor
                      ariaLabel={t('fuxiHall.manage.pageDescription')}
                      value={page.description_html}
                      onChange={(value) => setPage({ ...page, description_html: value })}
                    />
                  </div>
                </div>
                <fieldset className="space-y-3">
                  <legend>{t('fuxiHall.fame.floorSettings')}</legend>
                  <p className="text-sm text-muted-foreground">{t('fuxiHall.fame.floorHint')}</p>
                  {page.floors.map((floor, index) => (
                    <div key={floor.key} className="flex flex-wrap gap-2">
                      <Input
                        aria-label={t('fuxiHall.fame.floorName')}
                        maxLength={64}
                        placeholder={
                          ['top', 'second', 'first'].includes(floor.key)
                            ? t(`fuxiHall.fame.floors.${floor.key}`)
                            : t('fuxiHall.fame.floorName')
                        }
                        value={floor.name}
                        onChange={(event) =>
                          setPage({
                            ...page,
                            floors: page.floors.map((item) =>
                              item.key === floor.key ? { ...item, name: event.target.value } : item
                            ),
                          })
                        }
                      />
                      <Input
                        aria-label={t('fuxiHall.fame.capacity')}
                        type="number"
                        min={FLOOR_CAPACITY_MIN}
                        max={FLOOR_CAPACITY_MAX}
                        step={1}
                        value={floor.capacity}
                        onChange={(event) =>
                          setPage({
                            ...page,
                            floors: page.floors.map((item) =>
                              item.key === floor.key
                                ? {
                                    ...item,
                                    capacity: parseIntegerInput(
                                      event.target.value,
                                      FLOOR_CAPACITY_MAX
                                    ),
                                  }
                                : item
                            ),
                          })
                        }
                      />
                      <Button
                        type="button"
                        aria-label={t('fuxiHall.fame.moveUp')}
                        isDisabled={index === 0}
                        onClick={() => {
                          const floors = [...page.floors]
                          ;[floors[index - 1], floors[index]] = [floors[index], floors[index - 1]]
                          setPage({ ...page, floors })
                        }}
                      >
                        ↑
                      </Button>
                      <Button
                        type="button"
                        aria-label={t('fuxiHall.fame.moveDown')}
                        isDisabled={index === page.floors.length - 1}
                        onClick={() => {
                          const floors = [...page.floors]
                          ;[floors[index + 1], floors[index]] = [floors[index], floors[index + 1]]
                          setPage({ ...page, floors })
                        }}
                      >
                        ↓
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() =>
                          setPage({
                            ...page,
                            floors: page.floors.filter((item) => item.key !== floor.key),
                          })
                        }
                      >
                        {t('common.delete')}
                      </Button>
                    </div>
                  ))}
                  <Button
                    type="button"
                    variant="outline"
                    isDisabled={page.floors.length >= 12}
                    onClick={() =>
                      setPage({
                        ...page,
                        floors: [
                          ...page.floors,
                          {
                            key: `floor-${Date.now()}`,
                            name: t('fuxiHall.fame.newFloor'),
                            capacity: 12,
                          },
                        ],
                      })
                    }
                  >
                    {t('fuxiHall.fame.addFloor')}
                  </Button>
                </fieldset>
                <Button type="button" onClick={() => void savePage()} isDisabled={saving}>
                  {t('common.save')}
                </Button>
              </div>
            </div>
            <div className="rounded-lg border bg-card p-5">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold">{t('fuxiHall.manage.cardList')}</h2>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    isDisabled={refreshing || saving}
                    onClick={() => void refresh()}
                  >
                    {t(
                      refreshing
                        ? 'fuxiHall.contributions.refreshing'
                        : 'fuxiHall.contributions.refresh'
                    )}
                  </Button>
                  <Button type="button" onClick={openCreate}>
                    {t('fuxiHall.manage.addCard')}
                  </Button>
                </div>
              </div>
              <div className="mt-4 space-y-2">
                {cards.map((card, index) => (
                  <div
                    key={card.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border p-3"
                  >
                    <div>
                      <p className="font-medium">{card.nickname}</p>
                      <p className="text-xs text-muted-foreground">
                        {page.floors.find((floor) => floor.key === card.floor_key)?.name ||
                          t(`fuxiHall.fame.floors.${card.floor_key}`)}{' '}
                        · {card.title_tags.join(' · ')}
                      </p>
                    </div>
                    <div className="flex gap-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void move(index, -1)}
                      >
                        ↑
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void move(index, 1)}
                      >
                        ↓
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => openEdit(card)}
                      >
                        {t('common.edit')}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        onClick={() => void removeCard(card)}
                      >
                        {t('common.delete')}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div className="rounded-lg border bg-card p-5">
            <h2 className="font-semibold">{t('fuxiHall.manage.previewPanel')}</h2>
            <FuxiHallBanner
              preview
              title={page.title || t('fuxiHall.manage.previewFallbackTitle')}
              subtitle={page.subtitle}
            />
            {page.description_html ? (
              <div
                className="mt-4 rounded bg-muted/50 p-3 [&_img]:max-w-full"
                dangerouslySetInnerHTML={{ __html: page.description_html }}
              />
            ) : null}
            {previewCards.length ? (
              <div className="mt-4 grid gap-3 md:grid-cols-2">
                {page.floors.map((floor) => (
                  <section key={floor.key} className="col-span-full space-y-3">
                    <h4>
                      {floor.name || t(`fuxiHall.fame.floors.${floor.key}`)} ·{' '}
                      {previewCards.filter((card) => card.floor_key === floor.key).length}/
                      {floor.capacity === '' ? '—' : floor.capacity}
                    </h4>
                    <div
                      className="mx-auto grid w-full grid-cols-[repeat(auto-fit,minmax(min(100%,300px),1fr))] gap-4"
                      style={{
                        maxWidth:
                          Math.max(
                            1,
                            previewCards.filter((card) => card.floor_key === floor.key).length
                          ) *
                            396 -
                          16,
                      }}
                    >
                      {previewCards
                        .filter((card) => card.floor_key === floor.key)
                        .map((card) => (
                          <FuxiHallMemberCard key={card.id} card={card} />
                        ))}
                    </div>
                  </section>
                ))}
              </div>
            ) : (
              <p className="mt-4 text-sm text-muted-foreground">
                {t('fuxiHall.manage.previewEmpty')}
              </p>
            )}
          </div>
        </div>
      ) : null}
      {dialogOpen && page ? (
        <FuxiHallCardEditor
          mode="admin"
          pageKey={pageKey}
          floors={page.floors}
          form={form}
          onFormChange={setForm}
          onClose={() => setDialogOpen(false)}
          onSaved={async () => {
            setDialogOpen(false)
            await load()
            notifySuccess(t('fuxiHall.manage.saveSuccess'))
          }}
        />
      ) : null}
    </section>
  )
}
