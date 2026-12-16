import { useState, type Dispatch, type SetStateAction } from 'react'
import { createCard, updateHallCard, updateHallOwnCard } from '@/api/generated/client'
import type { HallCardCreate, HallFloor, HallPageKey } from '@/api/generated/client'
import { unwrapContract } from '@/api/response'
import { RichTextEditor } from '@/components/rich-text-editor'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useI18n } from '@/i18n'
import {
  CONTRIBUTION_KEYS,
  CONTRIBUTION_OFFSET_MAX,
  CONTRIBUTION_OFFSET_MIN,
  FONT_SCALE_MAX,
  FONT_SCALE_MIN,
  parseIntegerInput,
  TITLE_TAG_MAX,
  validateBoundedInteger,
  validateContributionOffsets,
  type FuxiHallCardForm,
} from './fuxi-hall-manage-helpers'
import { FormDialog } from '@/components/ui/form-dialog'

// admin edits every field through the management API; self edits only the owner's
// presentation fields through the profile API, which re-checks ownership server-side.
export type FuxiHallCardEditorMode = 'admin' | 'self'

export function FuxiHallCardEditor({
  mode,
  pageKey,
  floors,
  form,
  onFormChange,
  onClose,
  onSaved,
}: {
  mode: FuxiHallCardEditorMode
  pageKey: HallPageKey
  floors: Pick<HallFloor, 'key' | 'name'>[]
  form: FuxiHallCardForm
  onFormChange: Dispatch<SetStateAction<FuxiHallCardForm>>
  onClose: () => void
  onSaved: () => Promise<void> | void
}) {
  const { t } = useI18n()
  const [tag, setTag] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const admin = mode === 'admin'
  const update = (patch: Partial<FuxiHallCardForm>) =>
    onFormChange((current) => ({ ...current, ...patch }))
  const addTag = () => {
    const next = tag.trim()
    if (next && !form.title_tags.includes(next)) {
      if (form.title_tags.length >= TITLE_TAG_MAX) return setError(t('fuxiHall.errors.titleTags'))
      update({ title_tags: [...form.title_tags, next] })
    }
    setTag('')
  }
  const submit = async () => {
    if (saving) return
    if (
      !form.nickname.trim() ||
      (admin && !form.main_character_name.trim()) ||
      (form.is_current_management && !form.title_tags.length)
    )
      return setError(
        t(admin ? 'fuxiHall.manage.requiredFields' : 'fuxiHall.manage.ownRequiredFields')
      )
    const fontScale = validateBoundedInteger(form.font_scale, FONT_SCALE_MIN, FONT_SCALE_MAX)
    if (fontScale === null) return setError(t('fuxiHall.errors.invalid'))
    const contributionOffsets = validateContributionOffsets(form.contribution_offsets)
    if (admin && !contributionOffsets) return setError(t('fuxiHall.errors.offsets'))
    setSaving(true)
    setError('')
    try {
      if (!admin) {
        await unwrapContract(
          updateHallOwnCard(form.id, {
            nickname: form.nickname,
            description_html: form.description_html,
            title_tags: form.title_tags,
            accent_color: form.accent_color,
            avatar_shape: form.avatar_shape,
            font_scale: fontScale,
          }),
          'fuxiHall.errors.save'
        )
      } else {
        const payload: HallCardCreate = {
          page_key: pageKey,
          nickname: form.nickname.trim(),
          main_character_name: form.main_character_name.trim(),
          title_tags: form.title_tags,
          description_html: form.description_html,
          accent_color: form.accent_color,
          avatar_shape: form.avatar_shape,
          font_scale: fontScale,
          contribution_offsets: contributionOffsets ?? undefined,
          visible: form.visible,
          floor_key: form.floor_key,
          is_current_management: form.is_current_management,
        }
        await unwrapContract(
          form.id ? updateHallCard(form.id, payload) : createCard(payload),
          'fuxiHall.errors.save'
        )
      }
      await onSaved()
    } catch (caught) {
      const value = caught instanceof Error ? caught.message : 'fuxiHall.errors.save'
      setError(value.startsWith('fuxiHall.') ? t(value) : value)
    } finally {
      setSaving(false)
    }
  }
  const close = () => {
    if (!saving) onClose()
  }
  return (
    <FormDialog
      open
      title={t(
        admin
          ? form.id
            ? 'fuxiHall.manage.editCard'
            : 'fuxiHall.manage.addCard'
          : 'fuxiHall.fame.editMine'
      )}
      onClose={close}
      closeLabel={t('common.close')}
      widthClass="w-full sm:max-w-3xl"
    >
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
        // Admins fill many fields in turn, so Enter in a field must not save a half-finished card.
        onKeyDown={(event) => {
          if (admin && event.key === 'Enter' && event.target instanceof HTMLInputElement)
            event.preventDefault()
        }}
      >
        <div className="grid gap-4 md:grid-cols-2">
          {admin && (
            <>
              <label className="space-y-2">
                <span>{t('fuxiHall.fame.floor')}</span>
                <Select
                  selectedKey={form.floor_key}
                  onSelectionChange={(key) => update({ floor_key: String(key) })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {floors.map((floor) => (
                      <SelectItem key={floor.key} id={floor.key}>
                        {floor.name || t(`fuxiHall.fame.floors.${floor.key}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <label className="flex items-center gap-2">
                <Checkbox
                  isSelected={form.is_current_management}
                  onChange={(value) => update({ is_current_management: value })}
                />
                {t('fuxiHall.fame.current')}
              </label>
            </>
          )}
          <label className="space-y-2">
            <span className="text-sm">{t('fuxiHall.manage.nickname')}</span>
            <Input
              maxLength={256}
              value={form.nickname}
              disabled={saving}
              onChange={(event) => update({ nickname: event.target.value })}
            />
          </label>
          {admin && (
            <label className="space-y-2">
              <span className="text-sm">{t('fuxiHall.manage.mainCharacterName')}</span>
              <Input
                value={form.main_character_name}
                onChange={(event) => update({ main_character_name: event.target.value })}
              />
            </label>
          )}
          <div className="space-y-2 md:col-span-2">
            <span className="text-sm">{t('fuxiHall.manage.title')}</span>
            <div className="flex gap-2">
              <Input
                aria-label={t('fuxiHall.manage.title')}
                value={tag}
                maxLength={32}
                placeholder={t('fuxiHall.manage.titleTagPlaceholder')}
                onChange={(event) => setTag(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    addTag()
                  }
                }}
              />
              <Button type="button" onClick={addTag}>
                {t('fuxiHall.manage.addTitleTag')}
              </Button>
            </div>
            <div className="flex flex-wrap gap-1">
              {form.title_tags.map((item) => (
                <Button
                  key={item}
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    update({ title_tags: form.title_tags.filter((value) => value !== item) })
                  }
                >
                  {item} ×
                </Button>
              ))}
            </div>
          </div>
          <label className="space-y-2">
            <span className="text-sm">{t('fuxiHall.manage.avatarShape')}</span>
            <Select
              selectedKey={form.avatar_shape}
              onSelectionChange={(key) =>
                update({ avatar_shape: String(key) as FuxiHallCardForm['avatar_shape'] })
              }
            >
              <SelectTrigger className="h-10 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem id="circle">{t('fuxiHall.manage.avatarShapeCircle')}</SelectItem>
                <SelectItem id="rounded">{t('fuxiHall.manage.avatarShapeRounded')}</SelectItem>
                <SelectItem id="square">{t('fuxiHall.manage.avatarShapeSquare')}</SelectItem>
              </SelectContent>
            </Select>
          </label>
          <label className="space-y-2">
            <span className="text-sm">{t('fuxiHall.manage.accentColor')}</span>
            <Input
              type="color"
              value={form.accent_color}
              onChange={(event) => update({ accent_color: event.target.value })}
            />
          </label>
          <label className="space-y-2">
            <span className="text-sm">{t('fuxiHall.manage.fontScale')}</span>
            <Input
              type="number"
              min={FONT_SCALE_MIN}
              max={FONT_SCALE_MAX}
              step={1}
              value={form.font_scale}
              onChange={(event) =>
                update({ font_scale: parseIntegerInput(event.target.value, FONT_SCALE_MAX) })
              }
            />
          </label>
          {admin && (
            <>
              <label className="flex items-center gap-2 pt-7">
                <Checkbox
                  isSelected={form.visible}
                  onChange={(visible) => update({ visible: visible === true })}
                />
                {t('fuxiHall.manage.visible')}
              </label>
              <fieldset className="space-y-3 md:col-span-2">
                <legend className="font-medium">{t('fuxiHall.contributions.offsets')}</legend>
                <p className="text-xs text-muted-foreground">
                  {t('fuxiHall.contributions.offsetHint')}
                </p>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {CONTRIBUTION_KEYS.map((key) => (
                    <label key={key} className="space-y-1">
                      <span className="text-sm">{t(`fuxiHall.contributions.${key}`)}</span>
                      <Input
                        type="number"
                        min={CONTRIBUTION_OFFSET_MIN}
                        max={CONTRIBUTION_OFFSET_MAX}
                        step={1}
                        value={form.contribution_offsets[key]}
                        onChange={(event) =>
                          update({
                            contribution_offsets: {
                              ...form.contribution_offsets,
                              [key]: parseIntegerInput(event.target.value, CONTRIBUTION_OFFSET_MAX),
                            },
                          })
                        }
                      />
                    </label>
                  ))}
                </div>
              </fieldset>
            </>
          )}
          <div className="space-y-2 md:col-span-2">
            <span className="text-sm">{t('fuxiHall.manage.cardDescription')}</span>
            <RichTextEditor
              ariaLabel={t('fuxiHall.manage.cardDescription')}
              value={form.description_html}
              onChange={(value) => update({ description_html: value })}
            />
          </div>
        </div>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" isDisabled={saving} onClick={close}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" isDisabled={saving}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </FormDialog>
  )
}
