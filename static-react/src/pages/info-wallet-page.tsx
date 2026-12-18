import { PageHeader, PageSection } from '@/components/ui/page-layout'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { DataTable, DEFAULT_LEDGER_PAGE_SIZE } from '@/components/ui/data-table'
import { useBusinessPage } from '@/hooks/use-business-page'
import { formatTime } from '@/lib/format'
import { formatIskPlain } from '@/lib/isk'
import { Button } from '@/components/ui/button'
import { useCallback, useState } from 'react'
import { listMyEveCharacters } from '@/api/generated/client'
import { getWalletJournal } from '@/api/generated/client'
import { unwrapContract } from '@/api/response'
import { useI18n } from '@/i18n'
import { formatJournalTypeLabel } from '@/lib/wallet-journal-type'
import { WalletAnalyticsSection } from './info-wallet-analytics/wallet-analytics-section'

export function InfoWalletPage() {
  const { t } = useI18n()
  const getCharacters = useCallback(
    () => unwrapContract(listMyEveCharacters(), 'fetch characters failed'),
    []
  )
  const roster = useBusinessPage(getCharacters)
  const characters = roster.data ?? []
  const [choice, setSelectedCharacterId] = useState<number>()
  const selectedCharacterId = choice ?? characters[0]?.character_id
  const [selectedRefType, setSelectedRefType] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_LEDGER_PAGE_SIZE)
  const request = useCallback(
    () =>
      unwrapContract(
        getWalletJournal({
          character_id: selectedCharacterId,
          page,
          page_size: pageSize,
          ref_types: selectedRefType ? [selectedRefType] : undefined,
        }),
        'fetch wallet failed'
      ),
    [selectedCharacterId, page, pageSize, selectedRefType]
  )
  const {
    data: wallet,
    loading,
    failed,
    retry,
  } = useBusinessPage(selectedCharacterId ? request : null)
  const refTypeOptions = wallet?.ref_types ?? (selectedRefType ? [selectedRefType] : [])
  return (
    <section className="space-y-4">
      <PageHeader title={t('infoWallet.title')} />

      <PageSection className="flex flex-wrap items-center gap-3">
        <label className="text-sm text-muted-foreground" htmlFor="wallet-character">
          {t('infoWallet.selectCharacter')}
        </label>
        <Select
          aria-label={t('infoWallet.selectCharacter')}
          selectedKey={String(selectedCharacterId ?? '')}
          onSelectionChange={(key) => {
            setSelectedCharacterId(Number(key))
            setPage(1)
            setSelectedRefType('')
          }}
        >
          <SelectTrigger id="wallet-character" className="h-8">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {characters.map((character) => (
              <SelectItem key={character.character_id} id={String(character.character_id ?? '')}>
                {character.character_name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <label className="text-sm text-muted-foreground" htmlFor="wallet-ref-type">
          {t('infoWallet.refType')}
        </label>
        <Select
          aria-label={t('infoWallet.refType')}
          selectedKey={String(selectedRefType ?? '')}
          onSelectionChange={(key) => {
            setSelectedRefType(String(key))
            setPage(1)
          }}
        >
          <SelectTrigger id="wallet-ref-type" className="h-8">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem id="">{t('infoWallet.allRefTypes')}</SelectItem>
            {refTypeOptions.map((refType) => (
              <SelectItem key={refType} id={String(refType ?? '')}>
                {formatJournalTypeLabel(refType, t)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </PageSection>

      {roster.loading && <p>{t('infoWallet.loading')}</p>}
      {roster.failed && (
        <div role="alert">
          {t('infoWallet.loadCharactersFailed')}
          <Button onPress={roster.retry}>{t('businessList.retry')}</Button>
        </div>
      )}
      {wallet && (
        <PageSection>
          <p className="text-sm text-muted-foreground">{t('infoWallet.balance')}</p>
          <p className="mt-1 text-2xl font-semibold">
            {formatIskPlain(wallet.balance)} {t('common.isk')}
          </p>
        </PageSection>
      )}
      {selectedCharacterId && (
        <>
          <WalletAnalyticsSection key={selectedCharacterId} characterId={selectedCharacterId} />
          <DataTable
            variant="ledger"
            ariaLabel={t('infoWallet.title')}
            data={wallet?.journals ?? []}
            getRowId={(row) => String(row.id)}
            loading={loading}
            error={failed ? t('infoWallet.loadWalletFailed') : null}
            loadingText={t('infoWallet.loading')}
            emptyText={t(selectedRefType ? 'businessList.noMatch' : 'businessList.noJournal')}
            onRetry={retry}
            onClearFilters={
              selectedRefType
                ? () => {
                    setSelectedRefType('')
                    setPage(1)
                  }
                : undefined
            }
            pagination={
              wallet
                ? {
                    page,
                    pageSize,
                    total: wallet.total,
                    onPageChange: setPage,
                    onPageSizeChange: (size) => {
                      setPageSize(size)
                      setPage(1)
                    },
                    pageSizeOptions: [20, 50, 100, 200],
                    previousLabel: t('businessList.previous'),
                    nextLabel: t('businessList.next'),
                    pageSizeLabel: t('infoContracts.pageSize'),
                  }
                : undefined
            }
            columns={[
              {
                id: 'date',
                header: t('infoWallet.columns.date'),
                cell: ({ row }) => formatTime(row.original.date),
              },
              {
                id: 'type',
                header: t('infoWallet.columns.refType'),
                cell: ({ row }) => formatJournalTypeLabel(row.original.ref_type, t),
              },
              {
                id: 'amount',
                header: t('infoWallet.columns.amount'),
                cell: ({ row }) => (
                  <div className="text-right tabular-nums">
                    {formatIskPlain(row.original.amount)}
                  </div>
                ),
              },
              {
                id: 'balance',
                header: t('infoWallet.columns.balance'),
                cell: ({ row }) => (
                  <div className="text-right tabular-nums">
                    {formatIskPlain(row.original.balance)}
                  </div>
                ),
              },
              { accessorKey: 'description', header: t('infoWallet.columns.description') },
            ]}
          />
        </>
      )}
    </section>
  )
}
