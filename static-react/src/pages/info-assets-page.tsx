import { PageHeader, PageSection } from '@/components/ui/page-layout'
import { BusinessPager } from '@/components/ui/business-pager'
import { useBusinessPage, useInfoLanguage } from '@/hooks/use-business-page'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useCallback, useState } from 'react'
import { getAssetLocations, getAssetLocationItems, getAssetChildren } from '@/api/generated/client'
import { unwrapContract } from '@/api/response'
import { useI18n } from '@/i18n'
import type { InfoAssetListItem, InfoAssetLocationSummary } from '@/api/generated/client'

const BLUEPRINT_CATEGORY_ID = 9

function getIconUrl(item: { category_id: number; type_id: number; is_blueprint_copy?: boolean }) {
  if (item.category_id === BLUEPRINT_CATEGORY_ID) {
    const suffix = item.is_blueprint_copy ? 'bpc' : 'bp'
    return `https://images.evetech.net/types/${item.type_id}/${suffix}?size=32`
  }
  return `https://images.evetech.net/types/${item.type_id}/icon?size=32`
}

function Retry({ message, retry }: { message: string; retry: () => void }) {
  const { t } = useI18n()
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2 p-2 text-destructive">
      <span>{message}</span>
      <Button variant="outline" onPress={retry}>
        {t('businessList.retry')}
      </Button>
    </div>
  )
}

function AssetRow({ item, depth = 0 }: { item: InfoAssetListItem; depth?: number }) {
  const { t } = useI18n()
  const language = useInfoLanguage()
  const [expanded, setExpanded] = useState(false)
  const [requested, setRequested] = useState(false)
  const request = useCallback(
    () =>
      unwrapContract(
        getAssetChildren({ language, parent_item_id: item.item_id }),
        'fetch asset children failed'
      ),
    [language, item.item_id]
  )
  const children = useBusinessPage(requested ? request : null)
  const content = (
    <>
      <img
        src={getIconUrl(item)}
        alt=""
        className="row-span-2 h-8 w-8 rounded border sm:row-span-1"
      />
      <span className="min-w-0 [overflow-wrap:anywhere]">
        {item.has_children && <span aria-hidden="true">{expanded ? '▾ ' : '▸ '}</span>}
        {item.type_name}
        {item.child_count > 0 && ` (${item.child_count})`}
      </span>
      <span className="text-right tabular-nums">×{item.quantity}</span>
      <span className="col-start-2 text-xs text-muted-foreground [overflow-wrap:anywhere] sm:col-start-auto sm:text-right">
        {item.group_name}
      </span>
      <span className="text-right text-xs text-muted-foreground [overflow-wrap:anywhere]">
        {item.character_name}
      </span>
    </>
  )
  const row =
    'grid w-full grid-cols-[2rem_minmax(0,1fr)_minmax(0,30%)] items-center gap-2 px-3 py-2 text-left text-sm sm:grid-cols-[2rem_minmax(0,1fr)_4rem_7rem_7rem]'
  if (!item.has_children) return <div className={row}>{content}</div>
  return (
    <>
      <Button
        variant="ghost"
        type="button"
        aria-expanded={expanded}
        className={`${row} h-auto whitespace-normal cursor-pointer rounded hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring`}
        onClick={() => {
          setRequested(true)
          setExpanded(!expanded)
        }}
      >
        {content}
      </Button>
      {expanded && (
        <div className={depth < 3 ? 'ml-3 border-l' : ''}>
          {children.failed && (
            <Retry message={t('infoAssets.childrenFailed')} retry={children.retry} />
          )}
          {children.loading && <p>{t('infoAssets.loading')}</p>}
          {children.data?.items?.map((child) => (
            <AssetRow key={child.item_id} item={child} depth={depth + 1} />
          ))}
        </div>
      )}
    </>
  )
}

function AssetLocation({ loc }: { loc: InfoAssetLocationSummary }) {
  const { t } = useI18n()
  const language = useInfoLanguage()
  const [expanded, setExpanded] = useState(false)
  const [page, setPage] = useState(0)
  const request = useCallback(
    () =>
      unwrapContract(
        getAssetLocationItems({ language, location_id: loc.location_id, page, page_size: 50 }),
        'fetch asset location items failed'
      ),
    [language, loc.location_id, page]
  )
  const items = useBusinessPage(page ? request : null)
  return (
    <div className="rounded-lg border bg-card">
      <Button
        variant="ghost"
        type="button"
        aria-expanded={expanded}
        className="flex h-auto w-full cursor-pointer whitespace-normal flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => {
          setExpanded(!expanded)
          if (!page) setPage(1)
        }}
      >
        <span className="[overflow-wrap:anywhere]">{loc.location_name}</span>
        <span className="flex flex-wrap gap-3 text-xs text-muted-foreground">
          <span>{t('info.assetItemSummary', { count: loc.top_level_count })}</span>
          <span>{t('info.assetCharacterSummary', { count: loc.character_count })}</span>
        </span>
      </Button>
      {expanded && (
        <div className="space-y-1 pb-2">
          {items.failed && (
            <Retry message={t('infoAssets.locationItemsFailed')} retry={items.retry} />
          )}
          {items.loading && <p>{t('infoAssets.loading')}</p>}
          {items.data && (
            <>
              {!items.data.items?.length && <p>{t('info.assetNoItemsInLocation')}</p>}
              {items.data.items?.map((item) => (
                <AssetRow key={item.item_id} item={item} />
              ))}
              <BusinessPager
                label={loc.location_name}
                page={page}
                size={50}
                total={items.data.total_root_items}
                onPage={setPage}
              />
            </>
          )}
        </div>
      )}
    </div>
  )
}

export function InfoAssetsPage() {
  const { t } = useI18n()
  const language = useInfoLanguage()
  const [keyword, setKeyword] = useState('')
  const [page, setPage] = useState(1)
  const request = useCallback(
    () =>
      unwrapContract(
        getAssetLocations({ language, page, page_size: 20, keyword: keyword || undefined }),
        'fetch asset locations failed'
      ),
    [language, page, keyword]
  )
  const { data, loading, failed, retry } = useBusinessPage(request)
  return (
    <section className="space-y-4">
      <PageHeader title={t('infoAssets.title')} />
      <PageSection className="flex flex-wrap items-center gap-2">
        <Input
          aria-label={t('infoAssets.search')}
          value={keyword}
          onChange={(event) => {
            setKeyword(event.target.value)
            setPage(1)
          }}
          placeholder={t('infoAssets.search')}
        />
        {data && (
          <span className="text-xs text-muted-foreground" data-testid="asset-stats">
            {t('info.assetCount')}: {data.total_items} | {t('info.locationName')}:{' '}
            {data.total_locations}
          </span>
        )}
      </PageSection>
      {loading && <p>{t('infoAssets.loading')}</p>}
      {failed && <Retry message={t('infoAssets.locationsFailed')} retry={retry} />}
      {data && (
        <>
          {!data.locations?.length && (
            <p>{t(keyword ? 'businessList.noMatch' : 'infoAssets.empty')}</p>
          )}
          {data.locations?.map((loc) => (
            <AssetLocation key={loc.location_id} loc={loc} />
          ))}
          <BusinessPager
            label={t('infoAssets.title')}
            page={page}
            size={20}
            total={data.total_locations}
            onPage={setPage}
          />
        </>
      )}
    </section>
  )
}
