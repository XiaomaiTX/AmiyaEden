import { Textarea } from '@/components/ui/textarea'
import { useCallback, useEffect, useState } from 'react'
import {
  adminCreate,
  deleteToolBookmark,
  listToolBookmarks,
  listVisible,
  updateToolBookmark,
} from '@/api/generated/client'
import { unwrapContract } from '@/api/response'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { confirmAction, notifyError, notifySuccess, notifyWarning } from '@/feedback'
import { useI18n } from '@/i18n'
import { groupToolBookmarks } from '@/lib/tool-bookmark-groups'
import { useSessionStore } from '@/stores'
import type { ToolBookmark, ToolBookmarkCreateInput } from '@/api/generated/client'
import { FormDialog } from '@/components/ui/form-dialog'

const emptyForm: Omit<ToolBookmarkCreateInput, 'sort_order'> & { sort_order: string } = {
  group_name: '',
  name: '',
  url: '',
  description: '',
  is_enabled: true,
  sort_order: '',
}

function getErrorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback
}

export function InfoToolBookmarksPage() {
  const { t } = useI18n()
  const roles = useSessionStore((state) => state.roles)
  const isAdmin = roles.includes('admin') || roles.includes('super_admin')
  const [bookmarks, setBookmarks] = useState<ToolBookmark[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [editingBookmark, setEditingBookmark] = useState<ToolBookmark | null>(null)
  const [form, setForm] = useState(emptyForm)
  const groups = groupToolBookmarks(bookmarks)

  const loadBookmarks = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setBookmarks(
        await (isAdmin
          ? unwrapContract(listToolBookmarks(), t('infoToolBookmarks.loadFailed'))
          : unwrapContract(listVisible(), t('infoToolBookmarks.loadFailed')))
      )
    } catch (caughtError) {
      setBookmarks([])
      setError(getErrorMessage(caughtError, t('infoToolBookmarks.loadFailed')))
    } finally {
      setLoading(false)
    }
  }, [isAdmin, t])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadBookmarks()
    }, 0)

    return () => window.clearTimeout(timer)
  }, [loadBookmarks])

  const openCreateDialog = () => {
    setEditingBookmark(null)
    setForm({ ...emptyForm, sort_order: String(bookmarks.length + 1) })
    setDialogOpen(true)
  }

  const openEditDialog = (bookmark: ToolBookmark) => {
    setEditingBookmark(bookmark)
    setForm({
      group_name: bookmark.group_name,
      name: bookmark.name,
      url: bookmark.url,
      description: bookmark.description,
      is_enabled: bookmark.is_enabled,
      sort_order: String(bookmark.sort_order),
    })
    setDialogOpen(true)
  }

  const submitForm = async () => {
    const order = form.sort_order === '' ? undefined : Number(form.sort_order)
    if (order !== undefined && (!Number.isSafeInteger(order) || order < 0)) {
      notifyWarning(t('infoToolBookmarks.invalidSort'))
      return
    }
    const data: ToolBookmarkCreateInput = {
      ...form,
      sort_order: order,
      group_name: form.group_name?.trim() ?? '',
      name: form.name.trim(),
      url: form.url.trim(),
      description: form.description?.trim() ?? '',
    }
    if (!data.name || !data.url) {
      notifyWarning(t('infoToolBookmarks.requiredFields'))
      return
    }

    setSaving(true)
    try {
      if (editingBookmark) {
        await unwrapContract(
          updateToolBookmark(editingBookmark.id, data),
          'update tool bookmark failed'
        )
      } else {
        await unwrapContract(adminCreate(data), 'create tool bookmark failed')
      }
      setDialogOpen(false)
      notifySuccess(t('infoToolBookmarks.saveSuccess'))
      await loadBookmarks()
    } catch (caughtError) {
      notifyError(getErrorMessage(caughtError, t('infoToolBookmarks.saveFailed')))
    } finally {
      setSaving(false)
    }
  }

  const removeBookmark = async (bookmark: ToolBookmark) => {
    const confirmed = await confirmAction({
      title: t('common.delete'),
      message: t('infoToolBookmarks.deleteConfirm', { name: bookmark.name }),
      confirmText: t('common.delete'),
      cancelText: t('common.cancel'),
    })
    if (!confirmed) {
      return
    }

    try {
      await unwrapContract(deleteToolBookmark(bookmark.id), 'delete tool bookmark failed')
      notifySuccess(t('infoToolBookmarks.deleteSuccess'))
      await loadBookmarks()
    } catch (caughtError) {
      notifyError(getErrorMessage(caughtError, t('infoToolBookmarks.deleteFailed')))
    }
  }

  return (
    <section className="space-y-4">
      <div className="rounded-lg border bg-card p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl font-semibold">{t('infoToolBookmarks.title')}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{t('infoToolBookmarks.subtitle')}</p>
          </div>
          {isAdmin ? (
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => void loadBookmarks()}
                isDisabled={loading}
              >
                {t('common.refresh')}
              </Button>
              <Button type="button" onClick={openCreateDialog}>
                {t('infoToolBookmarks.add')}
              </Button>
            </div>
          ) : null}
        </div>
      </div>

      {error ? (
        <div role="alert" className="flex flex-wrap gap-2 items-center text-sm text-destructive">
          {error}
          <Button variant="outline" onPress={() => void loadBookmarks()}>
            {t('common.retry')}
          </Button>
        </div>
      ) : null}
      {loading ? (
        <p role="status" className="text-sm text-muted-foreground">
          {t('infoToolBookmarks.loading')}
        </p>
      ) : null}

      {!loading && !error && bookmarks.length === 0 ? (
        <div className="rounded-lg border bg-card p-8 text-center text-sm text-muted-foreground">
          {t('infoToolBookmarks.empty')}
        </div>
      ) : null}

      {!loading && bookmarks.length > 0 ? (
        <div className="space-y-6">
          {groups.map((group) => (
            <section key={group.name} className="space-y-3">
              <h2 className="text-lg font-semibold">
                {group.name || t('infoToolBookmarks.ungrouped')}{' '}
                <span className="text-sm font-normal text-muted-foreground">
                  ({group.items.length})
                </span>
              </h2>
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {group.items.map((bookmark) => (
                  <article
                    key={bookmark.id}
                    className="flex flex-col gap-4 rounded-lg border bg-card p-4"
                  >
                    <div className="flex min-w-0 gap-3">
                      <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-muted text-sm font-semibold text-muted-foreground">
                        {bookmark.logo_url ? (
                          <img
                            src={bookmark.logo_url}
                            alt={bookmark.name}
                            className="size-full object-cover"
                            loading="lazy"
                          />
                        ) : (
                          bookmark.name.slice(0, 1)
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <a
                            className="font-semibold text-primary underline-offset-4 hover:underline"
                            href={bookmark.url}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {bookmark.name}
                          </a>
                          {isAdmin && !bookmark.is_enabled ? (
                            <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                              {t('infoToolBookmarks.disabled')}
                            </span>
                          ) : null}
                        </div>
                        {bookmark.description ? (
                          <p className="mt-2 text-sm">{bookmark.description}</p>
                        ) : null}
                        <p className="mt-2 break-all text-xs text-muted-foreground">
                          {bookmark.url}
                        </p>
                      </div>
                    </div>
                    {isAdmin ? (
                      <div className="flex justify-end gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => openEditDialog(bookmark)}
                        >
                          {t('common.edit')}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          onClick={() => void removeBookmark(bookmark)}
                        >
                          {t('common.delete')}
                        </Button>
                      </div>
                    ) : null}
                  </article>
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : null}

      {dialogOpen ? (
        <FormDialog
          open={dialogOpen}
          title={editingBookmark ? t('infoToolBookmarks.edit') : t('infoToolBookmarks.add')}
          onClose={() => setDialogOpen(false)}
          closeLabel={t('common.close')}
          widthClass="w-full max-w-sm"
        >
          <div className="space-y-4">
            <label className="block space-y-2">
              <span className="text-sm text-muted-foreground">{t('infoToolBookmarks.group')}</span>
              <Input
                list="tool-bookmark-groups"
                value={form.group_name ?? ''}
                maxLength={64}
                placeholder={t('infoToolBookmarks.groupHint')}
                onChange={(event) =>
                  setForm((current) => ({ ...current, group_name: event.target.value }))
                }
              />
              <datalist id="tool-bookmark-groups">
                {groups
                  .filter((group) => group.name)
                  .map((group) => (
                    <option key={group.name} value={group.name} />
                  ))}
              </datalist>
            </label>
            <label className="block space-y-2">
              <span className="text-sm text-muted-foreground">
                {t('infoToolBookmarks.fields.name')}
              </span>
              <Input
                value={form.name}
                maxLength={128}
                onChange={(event) =>
                  setForm((current) => ({ ...current, name: event.target.value }))
                }
              />
            </label>
            <label className="block space-y-2">
              <span className="text-sm text-muted-foreground">
                {t('infoToolBookmarks.fields.url')}
              </span>
              <Input
                value={form.url}
                onChange={(event) =>
                  setForm((current) => ({ ...current, url: event.target.value }))
                }
              />
            </label>
            <label className="block space-y-2">
              <span className="text-sm text-muted-foreground">
                {t('infoToolBookmarks.fields.description')}
              </span>
              <Textarea
                className="min-h-24"
                value={form.description ?? ''}
                maxLength={1024}
                onChange={(event) =>
                  setForm((current) => ({ ...current, description: event.target.value }))
                }
              />
            </label>
            <label className="block space-y-2">
              <span className="text-sm text-muted-foreground">
                {t('infoToolBookmarks.fields.sortOrder')}
              </span>
              <Input
                type="number"
                min={0}
                value={form.sort_order}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    sort_order: event.target.value,
                  }))
                }
              />
            </label>
            <label className="flex items-center gap-3 text-sm">
              <Checkbox
                isSelected={form.is_enabled ?? true}
                onChange={(selected) =>
                  setForm((current) => ({ ...current, is_enabled: selected === true }))
                }
              />
              {t('infoToolBookmarks.fields.enabled')}
            </label>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
                isDisabled={saving}
              >
                {t('common.cancel')}
              </Button>
              <Button type="button" onClick={() => void submitForm()} isDisabled={saving}>
                {saving ? t('infoToolBookmarks.saving') : t('common.save')}
              </Button>
            </div>
          </div>
        </FormDialog>
      ) : null}
    </section>
  )
}
