import { PageHeader, FilterActions } from '@/components/ui/page-layout'
import { confirmAction } from '@/feedback'
import { Textarea } from '@/components/ui/textarea'
import { DataTable } from '@/components/ui/data-table'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { getAdmissionEvidence, saveAdmission } from '@/api/admissions'
import {
  getAdmission,
  inviteAdmission,
  listAdmissionReviews,
  listMyAdmissions,
  rejectAdmission,
} from '@/api/generated/client'
import { unwrapContract } from '@/api/response'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useAdmissionContext } from '@/hooks/use-admission-context'
import { useI18n } from '@/i18n'
import {
  canAccessAdmission,
  compressAdmissionImage,
  readRequiredEvidence,
  requiredEvidenceFor,
} from '@/lib/admissions'
import { operationSalaryMessage } from '@/lib/operation-salary'
import { buildEveCharacterPortraitUrl } from '@/lib/eve-image'
import { useSessionStore, useBadgeStore } from '@/stores'
import { useSiteLink } from '@/stores/site-config-store'
import type {
  AdmissionApplication,
  AdmissionBlacklistHit,
  AdmissionContext,
  AdmissionDetail,
  AdmissionKind,
  AdmissionPage as AdmissionList,
  AdmissionStatus,
  AdmissionEvidenceKind as EvidenceKind,
} from '@/api/generated/client'

const statusBadgeClass: Record<AdmissionStatus, string> = {
  pending: 'bg-warning/10 text-warning',
  invited: 'bg-success/10 text-success-foreground',
  rejected: 'bg-destructive/10 text-destructive',
}
const fieldClass = 'w-full rounded-md border border-input bg-background px-3 py-2'
function admissionTargetName(targets: AdmissionContext['targets'] | undefined, id: number) {
  return targets?.find((target) => target.corporation_id === id)?.name || String(id)
}

function errorKey(error: unknown) {
  return error instanceof Error && error.message.startsWith('admissions.errors.')
    ? error.message
    : 'admissions.errors.internal'
}

function AdmissionInstructions({
  kind,
  showSeatGuide,
}: {
  kind: AdmissionKind
  showSeatGuide: boolean
}) {
  const { t } = useI18n()
  const seatDirectory = useSiteLink('seat_directory')
  const recruitGuide = useSiteLink('recruit_guide')
  // 目标未要求 SeAT 截图时不展示强制绑定说明（小号申请保持原有提示）。
  if (kind === 'new_member' && !showSeatGuide) return null
  return (
    <>
      <p className={kind === 'alt' ? 'font-semibold text-destructive' : 'text-muted-foreground'}>
        {t(kind === 'alt' ? 'admissions.altHint' : 'admissions.seatHint')
          .split('{seat}')
          .map((text, index) => (
            <span key={index}>
              {index > 0 &&
                (seatDirectory ? (
                  <a
                    className="text-primary underline"
                    href={seatDirectory}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {t('admissions.seat')}
                  </a>
                ) : (
                  <span>{t('admissions.seat')}</span>
                ))}
              {text}
            </span>
          ))}
      </p>
      {/* 申请说明外链复用公开配置 links.recruit_guide；未配置时隐藏，不作为必填项。 */}
      {recruitGuide && (
        <p>
          <a
            className="text-primary underline"
            href={recruitGuide}
            target="_blank"
            rel="noreferrer"
          >
            {t('admissions.recruitGuide')}
          </a>
        </p>
      )}
    </>
  )
}

function EvidenceImage({ id, kind }: { id: number; kind: EvidenceKind }) {
  const { t } = useI18n()
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    let cancelled = false
    let objectUrl = ''
    void getAdmissionEvidence(id, kind)
      .then((blob) => {
        objectUrl = URL.createObjectURL(blob)
        if (!cancelled) setUrl(objectUrl)
        else URL.revokeObjectURL(objectUrl)
      })
      .catch((error) => {
        if (!cancelled) setError(errorKey(error))
      })
    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [id, kind])
  if (error) return <p role="alert">{t(error)}</p>
  return url ? (
    <a href={url} target="_blank" rel="noreferrer">
      <img
        src={url}
        alt={t(`admissions.${kind}`)}
        className="max-h-96 w-full object-contain object-left"
      />
    </a>
  ) : (
    <p>{t('admissions.loading')}</p>
  )
}

function UploadPreview({ blob, kind }: { blob: Blob; kind: EvidenceKind }) {
  const { t } = useI18n()
  const image = useRef<HTMLImageElement>(null)
  useEffect(() => {
    const value = URL.createObjectURL(blob)
    if (image.current) image.current.src = value
    return () => URL.revokeObjectURL(value)
  }, [blob])
  return (
    <img
      ref={image}
      alt={t(`admissions.${kind}`)}
      className="mt-2 max-h-64 max-w-full object-contain object-left"
    />
  )
}

function AdmissionForm({
  kind,
  context,
  application,
  onSaved,
}: {
  kind: AdmissionKind
  context: AdmissionContext
  application?: AdmissionApplication
  onSaved: (id: number) => void
}) {
  const { t } = useI18n()
  const [selectedTarget, setTarget] = useState(
    application?.target_corporation_id ?? context.targets[0]?.corporation_id
  )
  const target = context.targets.find((item) => item.corporation_id === selectedTarget)
  const hasTargets = context.targets.length > 0
  // 新增/显式换目标按目标当前要求；同目标编辑或重提沿用申请快照。
  const evidenceKinds = requiredEvidenceFor({
    application,
    applicationTargetId: application?.target_corporation_id,
    selectedTargetId: selectedTarget,
    target,
  })
  const requiresSeatProfile = kind === 'new_member' && evidenceKinds.includes('seat_profile')
  const [characters, setCharacters] = useState<number[]>(
    application?.characters.map((char) => char.character_id) ?? []
  )
  const pickers = useRef<Partial<Record<EvidenceKind, HTMLInputElement | null>>>({})
  const [files, setFiles] = useState<Partial<Record<EvidenceKind, { blob: Blob; name: string }>>>(
    {}
  )
  const [note, setNote] = useState(application?.note ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const eligible = canAccessAdmission(context, kind)
  const [openedAt] = useState(() => Date.now())
  const mustResubmit =
    kind === 'new_member' &&
    application?.status === 'rejected' &&
    Boolean(application.evidence_expires_at) &&
    Date.parse(application.evidence_expires_at!) <= openedAt
  const chooseFile = async (kind: EvidenceKind, file?: File) => {
    if (!file) return
    setBusy(true)
    setError('')
    try {
      const blob = await compressAdmissionImage(file)
      setFiles((previous) => ({ ...previous, [kind]: { blob, name: file.name } }))
    } catch (error) {
      setError(errorKey(error))
    } finally {
      setBusy(false)
    }
  }
  const submit = async (resubmit: boolean) => {
    if (busy || !target) return
    const targetName = target.name || String(target.corporation_id)
    // 首次提交与补正重提前确认申请人已在游戏内提交入团申请；修改待处理申请不再询问。
    const actionText = t(resubmit ? 'admissions.resubmit' : 'admissions.submit')
    if (
      (!application || resubmit) &&
      !(await confirmAction({
        title: actionText,
        confirmText: actionText,
        cancelText: t('common.cancel'),
        message: `${t('admissions.submitConfirmHint')}\n\n${t('admissions.submitConfirm', { corporation: targetName })}`,
      }))
    )
      return
    setBusy(true)
    setError('')
    try {
      // 只提交当前要求内的材料，换目标后残留的旧上传不会外发。
      const payloadFiles: Partial<Record<EvidenceKind, Blob>> = {}
      for (const kind of evidenceKinds) {
        const blob = files[kind]?.blob
        if (blob) payloadFiles[kind] = blob
      }
      const result = await saveAdmission(
        {
          kind,
          target_corporation_id: target.corporation_id,
          character_ids: characters,
          ...(kind === 'alt' ? { note } : {}),
          expected_version: application?.version ?? 0,
        },
        payloadFiles,
        application?.id,
        resubmit
      )
      onSaved(result.id)
    } catch (error) {
      setError(errorKey(error))
    } finally {
      setBusy(false)
    }
  }
  if (!eligible) return <p role="alert">{t('admissions.denied')}</p>
  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault()
        void submit(mustResubmit)
      }}
    >
      <p>
        {t(kind === 'alt' ? 'admissions.altBindHint' : 'admissions.bindHint')}{' '}
        <Link className="text-primary underline" to="/characters">
          {t('admissions.bind')}
        </Link>
      </p>
      <AdmissionInstructions kind={kind} showSeatGuide={requiresSeatProfile} />
      {kind === 'alt' && (
        <div>
          <h3 className="mb-1 font-medium">{t('admissions.contacts')}</h3>
          <p>
            {context.qq ? `QQ: ${context.qq}` : ''}{' '}
            {context.discord_id ? `Discord: ${context.discord_id}` : ''}
          </p>
        </div>
      )}
      <div className="block space-y-2">
        <span id="admissions-target-label">{t('admissions.target')}</span>
        <Select
          aria-labelledby="admissions-target-label"
          className="w-full"
          isDisabled={busy || !hasTargets}
          placeholder={hasTargets ? t('admissions.chooseTarget') : ''}
          selectedKey={String(target?.corporation_id ?? '')}
          onSelectionChange={(key) => {
            setTarget(Number(key))
            setCharacters([])
          }}
        >
          <SelectTrigger className={fieldClass}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {context.targets.map((item) => (
              <SelectItem key={item.corporation_id} id={String(item.corporation_id)}>
                {item.name || String(item.corporation_id)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <fieldset className="min-w-0 space-y-2">
        <legend className="mb-2 font-medium">{t('admissions.characters')}</legend>
        <div className="grid max-w-[960px] grid-cols-[repeat(auto-fill,minmax(min(100%,220px),1fr))] gap-2">
          {context.characters.map((char) => {
            const disabled = busy || !target || char.corporation_id === target.corporation_id
            const selected = characters.includes(char.character_id)
            return (
              <div
                key={char.character_id}
                title={char.character_name}
                className={`flex min-h-11 min-w-0 items-center gap-2 rounded-full border px-2.5 py-[7px] focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary ${
                  disabled
                    ? 'cursor-not-allowed border-border bg-muted text-muted-foreground'
                    : selected
                      ? 'cursor-pointer border-primary bg-primary/10 ring-1 ring-inset ring-primary'
                      : 'cursor-pointer border-primary/30 bg-primary/5 hover:border-primary hover:bg-primary/10'
                }`}
                onClick={() => {
                  if (disabled) return
                  setCharacters((previous) =>
                    previous.includes(char.character_id)
                      ? previous.filter((id) => id !== char.character_id)
                      : [...previous, char.character_id]
                  )
                }}
              >
                {/* RAC Checkbox 自带 label，阻止冒泡避免与整块点击重复切换。 */}
                <span onClick={(event) => event.stopPropagation()}>
                  <Checkbox
                    aria-label={char.character_name}
                    className="size-4 shrink-0 cursor-[inherit]"
                    isDisabled={disabled}
                    isSelected={selected}
                    onChange={(checked) =>
                      setCharacters((previous) =>
                        checked === true
                          ? [...previous, char.character_id]
                          : previous.filter((id) => id !== char.character_id)
                      )
                    }
                  />
                </span>
                <img
                  className={`size-7 shrink-0 rounded-full object-cover ${disabled ? 'opacity-50 grayscale' : ''}`}
                  src={buildEveCharacterPortraitUrl(char.character_id, 64)}
                  alt=""
                  width={28}
                  height={28}
                  loading="lazy"
                />
                <span className="truncate text-[13px] font-medium leading-5">
                  {char.character_name}
                </span>
              </div>
            )
          })}
        </div>
      </fieldset>
      {kind === 'alt' && (
        <label className="block space-y-2">
          <span>{t('admissions.note')}</span>
          <Textarea
            rows={5}
            maxLength={2000}
            placeholder={t('admissions.noteHint')}
            disabled={busy}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </label>
      )}
      {kind === 'new_member' && evidenceKinds.length > 0 && (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            {evidenceKinds.map((kind) => (
              <fieldset className="min-w-0 space-y-2 rounded-md border p-4" key={kind}>
                <legend className="font-medium">
                  <span className="text-destructive" aria-hidden="true">
                    *
                  </span>{' '}
                  {t(`admissions.${kind}`)} ({t('admissions.required')})
                </legend>
                <input
                  aria-label={t(`admissions.${kind}`)}
                  aria-required="true"
                  hidden
                  ref={(element) => {
                    pickers.current[kind] = element
                  }}
                  type="file"
                  accept="image/jpeg,image/png"
                  disabled={busy}
                  onChange={(event) => {
                    void chooseFile(kind, event.target.files?.[0])
                    event.target.value = ''
                  }}
                />
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    isDisabled={busy}
                    onPress={() => pickers.current[kind]?.click()}
                    aria-label={`${t(files[kind] ? 'admissions.replaceImage' : 'admissions.chooseImage')} · ${t(`admissions.${kind}`)}`}
                  >
                    {t(files[kind] ? 'admissions.replaceImage' : 'admissions.chooseImage')}
                  </Button>
                  {files[kind] && (
                    <Button
                      type="button"
                      variant="outline"
                      isDisabled={busy}
                      onPress={() => {
                        setFiles((prev) => ({ ...prev, [kind]: undefined }))
                        setError('')
                      }}
                    >
                      {t('admissions.removeImage')}
                    </Button>
                  )}
                </div>
                <p role="status" className="[overflow-wrap:anywhere]">
                  {files[kind] && t('admissions.imageSelected', { name: files[kind].name })}
                </p>
                {files[kind] && <UploadPreview blob={files[kind].blob} kind={kind} />}
              </fieldset>
            ))}
          </div>
        </>
      )}
      {(!hasTargets || error) && (
        <p role="alert" className="text-destructive">
          {t(!hasTargets ? 'admissions.noTargets' : error)}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" isDisabled={busy || !target || characters.length === 0}>
          {t(
            mustResubmit
              ? 'admissions.resubmit'
              : application
                ? 'admissions.save'
                : 'admissions.submit'
          )}
        </Button>
        {application?.status === 'rejected' && !mustResubmit && (
          <Button
            type="button"
            isDisabled={busy || !target || characters.length === 0}
            onClick={() => void submit(true)}
          >
            {t('admissions.resubmit')}
          </Button>
        )}
      </div>
    </form>
  )
}

export function AdmissionsPage() {
  const { t } = useI18n()
  const navigate = useNavigate()
  const location = useLocation()
  const { id } = useParams()
  const { context, loading: contextLoading, error: contextError, reload } = useAdmissionContext()
  const userID = useSessionStore((state) => state.characterId)
  const [detail, setDetail] = useState<AdmissionDetail | null>(null)
  const [list, setList] = useState<AdmissionList | null>(null)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [status, setStatus] = useState('pending')
  const [target, setTarget] = useState('')
  const [kind, setKind] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  // 处理失败后重新加载时保留的错误；加载开始会清空 error。
  const errorAfterReload = useRef('')
  const isEditing = Boolean(id) && location.pathname.endsWith('/edit')
  const mode = location.pathname.includes('/review')
    ? 'review'
    : location.pathname.endsWith('/new')
      ? 'new_member'
      : location.pathname.endsWith('/alt')
        ? 'alt'
        : 'history'
  const showList = !id && (mode === 'review' || mode === 'history')
  useEffect(() => {
    let cancelled = false
    const load = async () => {
      if (mode === 'new_member' || mode === 'alt') {
        setDetail(null)
        setList(null)
        setLoading(false)
        return
      }
      setLoading(true)
      setError(errorAfterReload.current)
      errorAfterReload.current = ''
      setDetail(null)
      setList(null)
      try {
        if (id) {
          const value = await unwrapContract(getAdmission(Number(id)), 'admissions.errors.internal')
          if (!cancelled) setDetail(value)
        } else {
          const params = {
            current: page,
            size: pageSize,
            status: mode === 'review' ? status : '',
            kind: mode === 'review' ? kind : '',
            ...(mode === 'review' && target ? { target_corporation_id: target } : {}),
          }
          const value = await unwrapContract(
            mode === 'review' ? listAdmissionReviews(params) : listMyAdmissions(params),
            'admissions.errors.internal'
          )
          if (!cancelled) setList(value)
        }
      } catch (error) {
        if (!cancelled) setError(errorKey(error))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [id, mode, page, pageSize, status, target, revision, userID, kind])
  const refresh = () => {
    void reload()
    setRevision((value) => value + 1)
  }
  const ownCharacterIDs = new Set(context?.characters.map((char) => char.character_id) ?? [])
  // 小号申请无需核对截图，可在列表直接登记已邀请；本人申请由后端拒绝处理，列表不显示入口。
  const canInviteFromList = (app: AdmissionApplication) =>
    mode === 'review' &&
    app.kind === 'alt' &&
    app.status === 'pending' &&
    !app.characters.some((char) => ownCharacterIDs.has(char.character_id))
  const blacklistValue = (hit: AdmissionBlacklistHit) =>
    hit.kind === 'character'
      ? t('blacklist.characterValue', { name: hit.display, id: hit.value })
      : hit.display
  const refreshBadges = () => {
    const characterId = useSessionStore.getState().characterId
    if (characterId !== null)
      void useBadgeStore
        .getState()
        .load(characterId, true)
        .catch(() => undefined)
  }
  const saved = (id: number) => {
    refreshBadges()
    void reload()
    navigate(`/admissions/applications/${id}`)
    setRevision((value) => value + 1)
  }
  const process = async (
    action: 'invited' | 'reject',
    application: AdmissionApplication | undefined = detail?.application
  ) => {
    if (!application || busy) return
    setBusy(true)
    setError('')
    try {
      const salary =
        action === 'invited' && application.kind === 'new_member'
          ? await operationSalaryMessage('recruitment', 1, t)
          : ''
      const actionText = t(
        action === 'invited' ? 'admissions.markInvited' : 'admissions.rejectApplication'
      )
      if (
        !(await confirmAction({
          title: actionText,
          confirmText: actionText,
          cancelText: t('common.cancel'),
          message: [
            `#${application.id} · ${application.applicant_name} → ${admissionTargetName(context?.targets, application.target_corporation_id)}`,
            application.characters.map((char) => char.character_name).join(', '),
            t(action === 'invited' ? 'admissions.confirmInvited' : 'admissions.confirmReject'),
            action === 'reject' ? reason : '',
            salary,
          ]
            .filter(Boolean)
            .join('\n\n'),
        }))
      )
        return
      const input = { expected_version: application.version, reason: detail ? reason : '' }
      await unwrapContract(
        action === 'invited'
          ? inviteAdmission(application.id, input)
          : rejectAdmission(application.id, input),
        'admissions.errors.internal'
      )
      refreshBadges()
      setRevision((value) => value + 1)
    } catch (error) {
      const key = errorKey(error)
      if (key === 'admissions.errors.blacklisted') {
        // 黑名单可能在打开页面后刷新；重新加载以显示最新命中。
        errorAfterReload.current = key
        setRevision((value) => value + 1)
      } else setError(key)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="min-w-0 space-y-4">
      <PageHeader
        title={
          <>
            {t(`admissions.${isEditing ? 'editApplication' : id ? 'detail' : mode}`)}
            {id && ` #${id}`}
          </>
        }
        actions={
          <Button
            variant="outline"
            onClick={isEditing ? () => navigate(`/admissions/applications/${id}`) : refresh}
          >
            {t(isEditing ? 'admissions.backToDetails' : 'admissions.refresh')}
          </Button>
        }
      />
      {(contextLoading || (loading && !showList)) && <p role="status">{t('admissions.loading')}</p>}
      {((error && (!showList || list)) || contextError) && (
        <div role="alert" className="text-destructive">
          {t(error || 'admissions.errors.internal')}{' '}
          <Button variant="outline" onClick={refresh}>
            {t('admissions.retry')}
          </Button>
        </div>
      )}
      {!contextLoading &&
        (mode === 'new_member' || mode === 'alt') &&
        (context ? (
          <Card>
            <CardContent>
              <AdmissionForm key={mode} kind={mode} context={context} onSaved={saved} />
            </CardContent>
          </Card>
        ) : (
          <p>{t('admissions.denied')}</p>
        ))}
      {showList && (
        <>
          {mode === 'review' && (
            <div className="flex flex-wrap gap-3">
              <Select
                aria-label={t('admissions.kind')}
                className="w-44"
                selectedKey={kind}
                onSelectionChange={(key) => {
                  setKind(String(key))
                  setPage(1)
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem id="">{t('admissions.all')}</SelectItem>
                  {['new_member', 'alt'].map((value) => (
                    <SelectItem key={value} id={value}>
                      {t(`admissions.${value}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select
                aria-label={t('admissions.status')}
                className="w-44"
                selectedKey={status}
                onSelectionChange={(key) => {
                  setStatus(String(key))
                  setPage(1)
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {['pending', 'processed', 'invited', 'rejected', ''].map((value) => (
                    <SelectItem key={value} id={value}>
                      {t(`admissions.${value || 'all'}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select
                aria-label={t('admissions.target')}
                className="w-52"
                selectedKey={target}
                onSelectionChange={(key) => {
                  setTarget(String(key))
                  setPage(1)
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem id="">{t('admissions.all')}</SelectItem>
                  {context?.targets
                    .filter((item) =>
                      context.reviewable_corporation_ids.includes(item.corporation_id)
                    )
                    .map((item) => (
                      <SelectItem key={item.corporation_id} id={String(item.corporation_id)}>
                        {item.name || String(item.corporation_id)}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <DataTable<AdmissionList['list'][number]>
            ariaLabel={t(`admissions.${mode}`)}
            loading={loading}
            loadingText={t('admissions.loading')}
            emptyText={t('admissions.empty')}
            error={error && !list ? t(error) : null}
            onRetry={refresh}
            onClearFilters={
              mode === 'review' && (status || kind || target)
                ? () => {
                    setStatus('')
                    setKind('')
                    setTarget('')
                    setPage(1)
                  }
                : undefined
            }
            data={list?.list ?? []}
            getRowId={(app) => String(app.id)}
            columns={[
              { accessorKey: 'applicant_name', header: t('admissions.applicant') },
              {
                accessorKey: 'kind',
                header: t('admissions.kind'),
                cell: ({ row: { original: app } }) => t(`admissions.${app.kind}`),
              },
              {
                accessorKey: 'target_corporation_id',
                header: t('admissions.target'),
                cell: ({ row: { original: app } }) =>
                  admissionTargetName(context?.targets, app.target_corporation_id),
              },
              {
                id: 'characters',
                header: t('admissions.characters'),
                cell: ({ row: { original: app } }) => (
                  <div className="min-w-36 max-w-80 whitespace-normal [overflow-wrap:anywhere]">
                    {' '}
                    {app.characters.map((char) => char.character_name).join(', ')}
                    {app.note && (
                      <p className="mt-2 whitespace-pre-wrap break-words">
                        {t('admissions.note')}: {app.note}
                      </p>
                    )}
                  </div>
                ),
              },
              {
                accessorKey: 'status',
                header: t('admissions.status'),
                cell: ({ row: { original: app } }) => (
                  <div className="min-w-32 max-w-64 whitespace-normal">
                    {' '}
                    <span
                      className={`inline-flex rounded-md px-2 py-0.5 text-xs font-medium ${statusBadgeClass[app.status]}`}
                    >
                      {t(`admissions.${app.status}`)}
                    </span>
                    {app.blacklisted && (
                      <span className="ml-2 inline-flex rounded-md bg-destructive px-2 py-0.5 text-xs font-medium text-white">
                        {t('admissions.blacklist.tag')}
                      </span>
                    )}
                    {mode === 'review' && app.blacklist_screening === 'unavailable' && (
                      <p className="mt-1 text-xs text-destructive">
                        {t('admissions.blacklist.screeningUnavailable')}
                      </p>
                    )}
                    {app.closed_at && (
                      <div className="mt-1 space-y-1 text-xs text-muted-foreground">
                        <p>
                          {t('admissions.operator')}: {app.handler_name}
                        </p>
                        <time dateTime={app.closed_at}>
                          {new Date(app.closed_at).toLocaleString()}
                        </time>
                        {app.rejection_reason && (
                          <p
                            className="line-clamp-2 text-destructive [overflow-wrap:anywhere]"
                            title={app.rejection_reason}
                          >
                            {app.rejection_reason}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                ),
              },
              {
                accessorKey: 'submitted_at',
                header: t('admissions.submitted'),
                cell: ({ row: { original: app } }) => new Date(app.submitted_at).toLocaleString(),
              },
              {
                id: 'actions',
                header: t('common.operation'),
                cell: ({ row: { original: app } }) => (
                  <div className="flex flex-wrap gap-2">
                    {canInviteFromList(app) && (
                      <Button
                        type="button"
                        size="sm"
                        isDisabled={
                          busy || app.blacklisted || app.blacklist_screening === 'unavailable'
                        }
                        onClick={() => void process('invited', app)}
                      >
                        {t('admissions.invited')}
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => navigate(`/admissions/applications/${app.id}`)}
                    >
                      {t('admissions.detail')}
                    </Button>
                    {mode === 'history' && app.status !== 'invited' && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => navigate(`/admissions/applications/${app.id}/edit`)}
                      >
                        {t('admissions.editApplication')}
                      </Button>
                    )}
                  </div>
                ),
              },
            ]}
            pagination={{
              page,
              pageSize,
              total: list?.total ?? 0,
              onPageChange: setPage,
              onPageSizeChange: (size) => {
                setPageSize(size)
                setPage(1)
              },
              previousLabel: t('admissions.previous'),
              nextLabel: t('admissions.next'),
              pageSizeLabel: t('common.pageSize'),
            }}
          />
        </>
      )}
      {!loading && detail && isEditing && (
        <Card>
          <CardContent>
            {context && detail.is_owner && detail.application.status !== 'invited' ? (
              <>
                {detail.application.rejection_reason && (
                  <p className="mb-4 text-destructive">{detail.application.rejection_reason}</p>
                )}
                <AdmissionForm
                  key={`${detail.application.id}:${detail.application.version}`}
                  kind={detail.application.kind}
                  context={context}
                  application={detail.application}
                  onSaved={saved}
                />
              </>
            ) : (
              <p role="alert">{t('admissions.denied')}</p>
            )}
          </CardContent>
        </Card>
      )}
      {!loading && detail && !isEditing && (
        <>
          <Card>
            <CardContent className="space-y-2 break-words">
              <h2 className="text-lg font-semibold">
                #{detail.application.id} · {detail.application.applicant_name}
              </h2>
              <p className="mt-2">
                {t(`admissions.${detail.application.status}`)} ·{' '}
                {admissionTargetName(context?.targets, detail.application.target_corporation_id)}
              </p>
              <p>{detail.application.characters.map((char) => char.character_name).join(', ')}</p>
              <p>{t(`admissions.${detail.application.kind}`)}</p>
              {detail.application.closed_at && (
                <p className="mt-2 text-sm">
                  {t('admissions.operator')}: {detail.application.handler_name} ·{' '}
                  <time dateTime={detail.application.closed_at}>
                    {new Date(detail.application.closed_at).toLocaleString()}
                  </time>
                </p>
              )}
              <p className="mt-2">
                {detail.application.qq ? `QQ: ${detail.application.qq}` : ''}{' '}
                {detail.application.discord_id ? `Discord: ${detail.application.discord_id}` : ''}
              </p>
              {detail.application.note && (
                <div className="mt-3">
                  <h3 className="font-medium">{t('admissions.note')}</h3>
                  <p className="whitespace-pre-wrap break-words">{detail.application.note}</p>
                </div>
              )}
              {detail.application.rejection_reason && (
                <p className="mt-3 text-destructive">
                  {t('admissions.reason')}: {detail.application.rejection_reason}
                </p>
              )}
              {detail.application.evidence_expires_at && (
                <p className="mt-2 text-sm">
                  {t('admissions.expires')}:{' '}
                  {new Date(detail.application.evidence_expires_at).toLocaleString()}
                </p>
              )}
              {/* 无材料要求的申请没有可到期或可比对的截图，不展示相应提示。 */}
              {detail.application.kind === 'new_member' &&
                detail.evidence.length === 0 &&
                readRequiredEvidence(detail.application).length > 0 && (
                  <p className="text-destructive">{t('admissions.expired')}</p>
                )}
            </CardContent>
          </Card>
          <div className="grid gap-4 lg:grid-cols-2">
            {detail.evidence.map((evidence) => (
              <figure
                key={`${evidence.kind}:${evidence.updated_at}`}
                className="rounded-md border p-4"
              >
                <figcaption className="mb-3 font-medium">
                  {t(`admissions.${evidence.kind}`)}
                </figcaption>
                <EvidenceImage id={detail.application.id} kind={evidence.kind} />
              </figure>
            ))}
          </div>
          {detail.can_review && detail.application.status === 'pending' && (
            <Card>
              <CardHeader>
                <CardTitle>{t('admissions.reviewApplication')}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {detail.blacklist_screening === 'unavailable' && (
                  <p
                    role="alert"
                    className="rounded-md border border-destructive p-3 text-destructive"
                  >
                    {t('admissions.blacklist.screeningUnavailable')}
                  </p>
                )}
                {detail.blacklist_hits.length > 0 && (
                  <div
                    role="alert"
                    className="rounded-md border border-destructive p-3 text-destructive"
                  >
                    <p className="font-semibold">{t('admissions.blacklist.warning')}</p>
                    <ul className="mt-2 list-disc space-y-1 pl-5">
                      {detail.blacklist_hits.map((hit) => (
                        <li key={`${hit.kind}:${hit.value}`}>
                          <strong>{t(`blacklist.kinds.${hit.kind}`)}</strong>: {blacklistValue(hit)}
                          {hit.reason && (
                            <p className="whitespace-pre-line [overflow-wrap:anywhere]">
                              {hit.reason}
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <p>{t('admissions.manual')}</p>
                {detail.application.kind === 'new_member' &&
                  (['launcher', 'seat_profile'] as const).every((kind) =>
                    readRequiredEvidence(detail.application).includes(kind)
                  ) && (
                    <p className="rounded-md bg-muted p-3 text-sm">
                      {t('admissions.reviewEvidence')}
                    </p>
                  )}
                <label className="block space-y-2">
                  <span>{t('admissions.reason')}</span>
                  <Textarea
                    disabled={busy}
                    value={reason}
                    maxLength={4000}
                    rows={3}
                    placeholder={t('admissions.reasonHint')}
                    onChange={(event) => setReason(event.target.value)}
                  />
                </label>
                <FilterActions className="gap-3">
                  <Button
                    isDisabled={
                      busy ||
                      detail.blacklist_hits.length > 0 ||
                      detail.blacklist_screening === 'unavailable'
                    }
                    onClick={() => void process('invited')}
                  >
                    {t('admissions.invitedAction')}
                  </Button>
                  <Button
                    variant="destructive"
                    isDisabled={busy || !reason.trim()}
                    onClick={() => void process('reject')}
                  >
                    {t('admissions.rejectAction')}
                  </Button>
                </FilterActions>
              </CardContent>
            </Card>
          )}
          <Card>
            <CardContent>
              <h2 className="mb-3 text-lg font-semibold">{t('admissions.events')}</h2>
              <ol className="space-y-3 border-l pl-5">
                {detail.events.map((event) => (
                  <li key={event.id}>
                    <p>
                      {t(`admissions.${event.action}`)} · {event.actor_name} ·{' '}
                      {new Date(event.created_at).toLocaleString()}
                    </p>
                    {event.reason && <p className="text-muted-foreground">{event.reason}</p>}
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        </>
      )}
    </section>
  )
}
