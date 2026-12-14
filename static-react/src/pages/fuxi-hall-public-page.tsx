import { useCallback, useEffect, useState } from 'react'
import { getHall, listHallCards } from '@/api/generated/client'
import type { HallPageKey } from '@/api/generated/client'
import { unwrapContract } from '@/api/response'
import { FuxiHallMemberCard } from '@/components/fuxi-hall-member-card'
import { FuxiHallBanner } from '@/components/fuxi-hall-banner'
import { Button } from '@/components/ui/button'
import { notifyError } from '@/feedback/service'
import { useRole } from '@/hooks/use-permission'
import { useI18n } from '@/i18n'
import { FuxiHallCardEditor, type FuxiHallCardEditorMode } from './fuxi-hall-card-editor'
import { cardToForm, emptyCardForm, type FuxiHallCardForm } from './fuxi-hall-manage-helpers'
import type { FuxiHallCard, FuxiHallPublicPageResponse } from '@/types/api/fuxi-hall'

const pageKey: HallPageKey = 'hall-of-fame'

export function FuxiHallPublicPage() {
  const { t } = useI18n()
  // Server-side admin routes enforce this; the role check only decides which editor to offer.
  const canManage = useRole(['super_admin', 'admin'])
  const [data, setData] = useState<FuxiHallPublicPageResponse | null>(null)
  const [error, setError] = useState('')
  const [editorMode, setEditorMode] = useState<FuxiHallCardEditorMode | null>(null)
  const [form, setForm] = useState<FuxiHallCardForm>(emptyCardForm)
  const [opening, setOpening] = useState(false)
  const message = useCallback(
    (caught: unknown) => {
      const value = caught instanceof Error ? caught.message : 'fuxiHall.errors.load'
      return value.startsWith('fuxiHall.') ? t(value) : value
    },
    [t]
  )
  const load = useCallback(async () => {
    setError('')
    try {
      setData(await unwrapContract(getHall(), 'fuxiHall.errors.load'))
    } catch (caught) {
      setError(message(caught))
    }
  }, [message])
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [load])
  // Both editors start from a fresh copy of the card. The self editor rewrites every presentation
  // field, so a copy loaded long ago would undo an admin's later title or colour change. The
  // public payload omits contribution offsets, so the admin editor loads the management copy;
  // saving the public copy would reset its offsets to zero.
  const openEditor = async (mode: FuxiHallCardEditorMode, card: FuxiHallCard) => {
    setOpening(true)
    try {
      let fresh: FuxiHallCard | undefined
      if (mode === 'admin') {
        const cards = await unwrapContract(listHallCards(pageKey), 'fuxiHall.errors.load')
        fresh = cards.find((item) => item.id === card.id)
      } else {
        const hall = await unwrapContract(getHall(), 'fuxiHall.errors.load')
        setData(hall)
        fresh = hall.cards.find((item) => item.id === card.id)
        if (fresh && !fresh.can_edit) throw new Error('fuxiHall.errors.denied')
      }
      if (!fresh) throw new Error('fuxiHall.errors.cardNotFound')
      setForm(cardToForm(fresh))
      setEditorMode(mode)
    } catch (caught) {
      // A toast keeps the page-load banner, whose Retry reloads the hall, for load failures only.
      notifyError(message(caught))
    } finally {
      setOpening(false)
    }
  }
  return (
    <section className="fx-gallery">
      <FuxiHallBanner
        title={data?.page.title || t('fuxiHall.manage.previewFallbackTitle')}
        subtitle={data?.page.subtitle}
      >
        {data && data.page.floors.length > 1 && (
          <nav className="fx-index" aria-label={t('fuxiHall.fame.floorIndex')}>
            <span>{t('fuxiHall.fame.floorIndex')}</span>
            {data.page.floors.map((floor) => (
              <button
                key={floor.key}
                type="button"
                aria-controls={`fx-floor-${floor.key}`}
                onClick={() => {
                  const section = document.getElementById(`fx-floor-${floor.key}`)
                  section?.focus({ preventScroll: true })
                  section?.scrollIntoView({ block: 'start' })
                }}
              >
                {floor.name || t(`fuxiHall.fame.floors.${floor.key}`)}
              </button>
            ))}
          </nav>
        )}
      </FuxiHallBanner>
      {error && (
        <div role="alert" className="text-center text-destructive">
          {error}{' '}
          <Button variant="outline" onClick={() => void load()}>
            {t('fuxiHall.fame.retry')}
          </Button>
        </div>
      )}
      {!data && !error && <p>{t('common.loading')}</p>}
      {data?.page.description_html && (
        <article
          className="fx-intro"
          dangerouslySetInnerHTML={{ __html: data.page.description_html }}
        />
      )}
      {data && data.cards.length === 0 && (
        <p className="py-12 text-center text-muted-foreground">{t('fuxiHall.public.emptyTitle')}</p>
      )}
      {data?.page.floors.map((floor) => {
        const cards = data.cards.filter((card) => card.floor_key === floor.key)
        return (
          <section
            key={floor.key}
            aria-label={floor.name || t(`fuxiHall.fame.floors.${floor.key}`)}
            id={`fx-floor-${floor.key}`}
            tabIndex={-1}
            className="fx-floor"
          >
            <div className="fx-floor__heading">
              <h2>{floor.name || t(`fuxiHall.fame.floors.${floor.key}`)}</h2>
              <span>{t('fuxiHall.fame.memberCount', { count: cards.length })}</span>
            </div>
            <div className="fx-grid" style={{ maxWidth: Math.max(1, cards.length) * 396 - 16 }}>
              {cards.map((card) => (
                <FuxiHallMemberCard
                  key={card.id}
                  card={card}
                  action={
                    canManage ? (
                      <Button
                        variant="outline"
                        size="sm"
                        className="w-full"
                        isDisabled={opening}
                        onClick={() => void openEditor('admin', card)}
                      >
                        {t('common.edit')}
                      </Button>
                    ) : (
                      card.can_edit && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="w-full"
                          isDisabled={opening}
                          onClick={() => void openEditor('self', card)}
                        >
                          {t('fuxiHall.fame.editMine')}
                        </Button>
                      )
                    )
                  }
                />
              ))}
            </div>
          </section>
        )
      })}
      {editorMode && data && (
        <FuxiHallCardEditor
          mode={editorMode}
          pageKey={pageKey}
          floors={data.page.floors}
          form={form}
          onFormChange={setForm}
          onClose={() => setEditorMode(null)}
          onSaved={async () => {
            setEditorMode(null)
            await load()
          }}
        />
      )}
    </section>
  )
}
