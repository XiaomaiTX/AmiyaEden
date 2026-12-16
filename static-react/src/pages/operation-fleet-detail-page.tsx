import { confirmAction } from '@/feedback/service'
import { Badge } from '@/components/ui/badge'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { getInvites, syncESIMembers } from '@/api/generated/client'
import {
  manualAddMembers,
  createInvite,
  deactivateInvite,
  getFleet,
  issuePap,
  pingFleet,
  refreshFleetESI,
  getMembersWithPap,
  type FleetRecord,
} from '@/api/generated/client'
import { unwrapContract } from '@/api/response'
import { Button } from '@/components/ui/button'
import { DataTable, type ColumnDef } from '@/components/ui/data-table'
import { Textarea } from '@/components/ui/textarea'
import { useI18n } from '@/i18n'
import { useSessionStore } from '@/stores'
import type { FleetInvite, FleetMemberWithPap as MemberWithPap } from '@/api/generated/client'
import { FormDialog } from '@/components/ui/form-dialog'
import { formatDateTime, getErrorMessage } from './shop-page-utils'
import { FleetQQPingPanel } from './operation-fleet-qq-ping-panel'

function importanceBadgeVariant(value: string) {
  switch (value) {
    case 'cta':
      return 'warning'
    case 'strat_op':
      return 'success'
    default:
      return 'muted'
  }
}

export function OperationFleetDetailPage() {
  const { t } = useI18n()
  const navigate = useNavigate()
  const params = useParams<{ id: string }>()
  const fleetId = params.id ?? ''
  const roles = useSessionStore((state) => state.roles)
  const [fleet, setFleet] = useState<FleetRecord | null>(null)
  const [loading, setLoading] = useState(true)
  const [memberError, setMemberError] = useState<string | null>(null)
  const [invitesFailed, setInvitesFailed] = useState(false)
  const [membersLoading, setMembersLoading] = useState(true)
  const [invitesLoading, setInvitesLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [members, setMembers] = useState<MemberWithPap[]>([])
  const [memberTotal, setMemberTotal] = useState(0)
  const [memberPage, setMemberPage] = useState(1)
  const [memberPageSize, setMemberPageSize] = useState(20)
  const [invites, setInvites] = useState<FleetInvite[]>([])
  const [syncLoading, setSyncLoading] = useState(false)
  const [papLoading, setPapLoading] = useState(false)
  const [pingLoading, setPingLoading] = useState(false)
  const [inviteLoading, setInviteLoading] = useState(false)
  const [manualOpen, setManualOpen] = useState(false)
  const [manualLoading, setManualLoading] = useState(false)
  const [manualText, setManualText] = useState('')

  const canManageFleet = roles.some((role) =>
    ['super_admin', 'admin', 'fc', 'senior_fc'].includes(role)
  )

  const loadFleet = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      try {
        const refreshed = await unwrapContract(refreshFleetESI(fleetId), 'refresh fleet esi failed')
        setFleet(refreshed)
      } catch {
        setFleet(await unwrapContract(getFleet(fleetId), 'fetch fleet detail failed'))
      }
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, t('fleet.detail.loadFailed')))
      setFleet(null)
    } finally {
      setLoading(false)
    }
  }, [fleetId, t])

  const loadMembers = useCallback(async () => {
    setMemberError(null)
    setMembersLoading(true)
    try {
      const response = await unwrapContract(
        getMembersWithPap(fleetId, {
          current: memberPage,
          size: memberPageSize,
        }),
        'fetch fleet members with pap failed'
      )
      setMembers(response.list ?? [])
      setMemberTotal(response.total ?? 0)
      setMemberPage(response.page ?? memberPage)
      setMemberPageSize(response.pageSize ?? memberPageSize)
    } catch (caughtError) {
      setMemberError(getErrorMessage(caughtError, t('fleet.detail.loadFailed')))
      setMembers([])
      setMemberTotal(0)
    } finally {
      setMembersLoading(false)
    }
  }, [fleetId, memberPage, memberPageSize, t])

  const loadInvites = useCallback(async () => {
    setInvitesFailed(false)
    setInvitesLoading(true)
    try {
      setInvites(
        await unwrapContract(getInvites(fleetId), 'fetch fleet invites failed').then(
          (data) => data ?? []
        )
      )
    } catch {
      setInvitesFailed(true)
      setInvites([])
    } finally {
      setInvitesLoading(false)
    }
  }, [fleetId])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadFleet()
      void loadMembers()
      void loadInvites()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [loadFleet, loadInvites, loadMembers])

  const handleSyncESI = useCallback(async () => {
    setSyncLoading(true)
    try {
      await unwrapContract(syncESIMembers(fleetId), 'sync fleet members failed')
      setMemberPage(1)
      void loadMembers()
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, t('fleet.detail.syncFailed')))
    } finally {
      setSyncLoading(false)
    }
  }, [fleetId, loadMembers, t])

  const handleIssuePap = useCallback(async () => {
    if (
      !(await confirmAction({
        title: t('adminActions.issuePap'),
        message: `${fleet?.title ?? fleetId} (#${fleetId}) · ${t('fleet.detail.issuePapConfirm')}`,
        confirmText: t('adminActions.issuePap'),
        cancelText: t('common.cancel'),
      }))
    ) {
      return
    }

    setPapLoading(true)
    try {
      await unwrapContract(issuePap(fleetId), 'issue pap failed')
      void loadMembers()
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, t('fleet.detail.issuePapFailed')))
    } finally {
      setPapLoading(false)
    }
  }, [fleet?.title, fleetId, loadMembers, t])

  const handlePing = useCallback(async () => {
    setPingLoading(true)
    try {
      await unwrapContract(pingFleet(fleetId), 'ping fleet failed')
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, t('fleet.detail.pingFailed')))
    } finally {
      setPingLoading(false)
    }
  }, [fleetId, t])

  const handleCreateInvite = useCallback(async () => {
    setInviteLoading(true)
    try {
      await unwrapContract(createInvite(fleetId), 'create fleet invite failed')
      await loadInvites()
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, t('fleet.detail.inviteCreateFailed')))
    } finally {
      setInviteLoading(false)
    }
  }, [fleetId, loadInvites, t])

  const handleDeactivateInvite = useCallback(
    async (invite: FleetInvite) => {
      if (
        !(await confirmAction({
          title: t('fleet.invite.deactivate'),
          message: `${invite.id} · ${t('fleet.detail.inviteDeactivateConfirm')}`,
          confirmText: t('fleet.invite.deactivate'),
          cancelText: t('common.cancel'),
        }))
      ) {
        return
      }

      try {
        await unwrapContract(deactivateInvite(invite.id), 'deactivate fleet invite failed')
        await loadInvites()
      } catch (caughtError) {
        setError(getErrorMessage(caughtError, t('fleet.detail.inviteDeactivateFailed')))
      }
    },
    [loadInvites, t]
  )

  const handleManualAddMembers = useCallback(async () => {
    const names = Array.from(
      new Set(
        manualText
          .split('\n')
          .map((name) => name.trim())
          .filter(Boolean)
      )
    )

    if (names.length === 0) {
      setError(t('fleet.detail.manualAddEmpty'))
      return
    }

    setManualLoading(true)
    try {
      const result = await unwrapContract(
        manualAddMembers(fleetId, { character_names: names }),
        'add fleet members failed'
      )
      setManualOpen(false)
      setManualText('')
      if (result.added_character_names.length || result.missing_character_names.length) {
        void loadMembers()
      }
    } catch (caughtError) {
      setError(getErrorMessage(caughtError, t('fleet.detail.manualAddFailed')))
    } finally {
      setManualLoading(false)
    }
  }, [fleetId, loadMembers, manualText, t])

  const copyInviteLink = useCallback(
    async (invite: FleetInvite) => {
      const link = `${window.location.origin}/#/operation/join?code=${invite.code}`
      try {
        await navigator.clipboard.writeText(link)
      } catch {
        setError(t('common.copyFailed'))
      }
    },
    [t]
  )

  const refreshAll = useCallback(() => {
    void loadFleet()
    void loadMembers()
    void loadInvites()
  }, [loadFleet, loadInvites, loadMembers])

  const memberColumns = useMemo<ColumnDef<MemberWithPap>[]>(
    () => [
      { accessorKey: 'character_name', header: t('fleet.members.characterName') },
      {
        accessorKey: 'ship_type_id',
        header: t('fleet.members.shipType'),
        cell: ({ row }) => row.original.ship_type_id ?? '-',
      },
      {
        accessorKey: 'solar_system_id',
        header: t('fleet.members.solarSystem'),
        cell: ({ row }) => row.original.solar_system_id ?? '-',
      },
      {
        accessorKey: 'joined_at',
        header: t('fleet.members.joinedAt'),
        cell: ({ row }) => formatDateTime(row.original.joined_at),
      },
      {
        accessorKey: 'pap_count',
        header: t('fleet.pap.count'),
        cell: ({ row }) => row.original.pap_count ?? '-',
      },
    ],
    [t]
  )

  const inviteColumns = useMemo<ColumnDef<FleetInvite>[]>(
    () => [
      {
        accessorKey: 'code',
        header: t('fleet.invite.code'),
        cell: ({ row }) => (
          <code className="rounded bg-muted px-2 py-0.5 text-xs">{row.original.code}</code>
        ),
      },
      {
        accessorKey: 'active',
        header: t('common.status'),
        cell: ({ row }) => (
          <Badge variant={row.original.active ? 'success' : 'muted'}>
            {row.original.active ? t('fleet.invite.active') : t('fleet.invite.inactive')}
          </Badge>
        ),
      },
      {
        accessorKey: 'expires_at',
        header: t('fleet.invite.expiresAt'),
        cell: ({ row }) => formatDateTime(row.original.expires_at),
      },
      {
        id: 'actions',
        header: t('common.operation'),
        cell: ({ row }) => (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void copyInviteLink(row.original)}
            >
              {t('fleet.invite.copyLink')}
            </Button>
            {canManageFleet && row.original.active ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void handleDeactivateInvite(row.original)}
              >
                {t('fleet.invite.deactivate')}
              </Button>
            ) : null}
          </div>
        ),
      },
    ],
    [canManageFleet, copyInviteLink, handleDeactivateInvite, t]
  )

  return (
    <section className="space-y-4">
      <div className="rounded-lg border bg-card p-5">
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="outline" onClick={() => navigate('/operation/fleets')}>
            {t('common.back')}
          </Button>
          <div>
            <h1 className="text-xl font-semibold">{fleet?.title || t('fleet.detail.title')}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{t('fleet.detail.subtitle')}</p>
          </div>
        </div>
      </div>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {loading ? (
        <p className="text-sm text-muted-foreground">{t('fleet.detail.loading')}</p>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[1.2fr_0.8fr]">
        <div className="rounded-lg border bg-card p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">{t('fleet.detail.basicInfo')}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{t('fleet.detail.basicHint')}</p>
            </div>
            <Button type="button" variant="outline" onClick={refreshAll}>
              {t('common.refresh')}
            </Button>
          </div>

          {fleet ? (
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg border p-3">
                <div className="text-xs text-muted-foreground">{t('fleet.fields.fc')}</div>
                <div className="mt-1 font-medium">{fleet.fc_character_name}</div>
              </div>
              <div className="rounded-lg border p-3">
                <div className="text-xs text-muted-foreground">{t('fleet.fields.importance')}</div>
                <div className="mt-1">
                  <Badge variant={importanceBadgeVariant(fleet.importance)}>
                    {fleet.importance}
                  </Badge>
                </div>
              </div>
              <div className="rounded-lg border p-3">
                <div className="text-xs text-muted-foreground">{t('fleet.fields.papCount')}</div>
                <div className="mt-1 font-medium">{fleet.pap_count}</div>
              </div>
              <div className="rounded-lg border p-3">
                <div className="text-xs text-muted-foreground">{t('fleet.fields.esiFleetId')}</div>
                <div className="mt-1 font-medium">{fleet.esi_fleet_id ?? '-'}</div>
              </div>
              <div className="rounded-lg border p-3">
                <div className="text-xs text-muted-foreground">{t('fleet.fields.startAt')}</div>
                <div className="mt-1 font-medium">{formatDateTime(fleet.start_at)}</div>
              </div>
              <div className="rounded-lg border p-3">
                <div className="text-xs text-muted-foreground">{t('fleet.fields.endAt')}</div>
                <div className="mt-1 font-medium">{formatDateTime(fleet.end_at)}</div>
              </div>
              <div className="rounded-lg border p-3 sm:col-span-2">
                <div className="text-xs text-muted-foreground">{t('fleet.fields.description')}</div>
                <div className="mt-1 whitespace-pre-wrap">{fleet.description || '-'}</div>
              </div>
            </div>
          ) : null}
        </div>

        <div className="rounded-lg border bg-card p-5">
          <h2 className="text-lg font-semibold">{t('fleet.detail.actions')}</h2>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button
              type="button"
              onClick={() => void handleSyncESI()}
              isDisabled={!canManageFleet || syncLoading}
            >
              {t('fleet.members.syncESI')}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleIssuePap()}
              isDisabled={!canManageFleet || papLoading}
            >
              {t('fleet.pap.issue')}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => setManualOpen(true)}
              isDisabled={!canManageFleet}
            >
              {t('fleet.members.manualAdd')}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => void handlePing()}
              isDisabled={!canManageFleet || pingLoading}
            >
              {t('fleet.ping.send')}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleCreateInvite()}
              isDisabled={!canManageFleet || inviteLoading}
            >
              {t('fleet.invite.create')}
            </Button>
          </div>
          <div className="mt-4 space-y-2 text-sm text-muted-foreground">
            <div>{t('fleet.detail.memberCount', { count: memberTotal })}</div>
            <div>{t('fleet.detail.inviteCount', { count: invites.length })}</div>
          </div>
        </div>
      </div>

      <DataTable
        ariaLabel={t('fleet.detail.memberTitle')}
        onRetry={loadMembers}
        columns={memberColumns}
        data={members}
        getRowId={(member) => String(member.id)}
        loading={membersLoading}
        error={memberError}
        loadingText={t('common.loading')}
        emptyText={t('fleet.detail.memberEmpty')}
        pagination={{
          page: memberPage,
          pageSize: memberPageSize,
          total: memberTotal,
          onPageChange: setMemberPage,
          onPageSizeChange: (nextPageSize) => {
            setMemberPageSize(nextPageSize)
            setMemberPage(1)
          },
          pageSizeOptions: [10, 20, 50],
          previousLabel: t('welfareMy.pagination.prev'),
          nextLabel: t('welfareMy.pagination.next'),
          pageSizeLabel: t('welfareMy.pageSize'),
        }}
      />

      {canManageFleet && fleet?.id === fleetId ? (
        <FleetQQPingPanel key={fleetId} fleetId={fleetId} />
      ) : null}

      <DataTable
        ariaLabel={t('fleet.invite.title')}
        onRetry={loadInvites}
        error={invitesFailed ? t('fleet.detail.loadFailed') : null}
        columns={inviteColumns}
        data={invites}
        getRowId={(invite) => String(invite.id)}
        loading={invitesLoading}
        loadingText={t('common.loading')}
        emptyText={t('fleet.invite.empty')}
      />

      <FormDialog
        open={manualOpen}
        title={t('fleet.members.manualAdd')}
        onClose={() => setManualOpen(false)}
        closeLabel={t('common.close')}
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setManualOpen(false)}
              isDisabled={manualLoading}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              onClick={() => void handleManualAddMembers()}
              isDisabled={manualLoading}
            >
              {manualLoading ? t('fleet.members.manualAdding') : t('common.confirm')}
            </Button>
          </>
        }
      >
        <div className="space-y-2 text-sm">
          <Textarea
            className="min-h-40"
            value={manualText}
            placeholder={t('fleet.members.manualAddPlaceholder')}
            onChange={(event) => setManualText(event.target.value)}
          />
          <p className="text-muted-foreground">{t('fleet.members.manualAddHint')}</p>
        </div>
      </FormDialog>
    </section>
  )
}
