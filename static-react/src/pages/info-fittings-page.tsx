import { PageHeader, PageSection } from '@/components/ui/page-layout'
import { useInfoLanguage } from '@/hooks/use-business-page'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useMemo, useState } from 'react'
import { useEffect } from 'react'
import { getFittings } from '@/api/generated/client'
import { unwrapContract } from '@/api/response'
import { useI18n } from '@/i18n'
import type { InfoFitting, InfoFittings } from '@/api/generated/client'

export function InfoFittingsPage() {
  const { t } = useI18n()
  const language = useInfoLanguage()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [data, setData] = useState<InfoFittings | null>(null)
  const [selectedRace, setSelectedRace] = useState('')
  const [selectedGroup, setSelectedGroup] = useState('')
  const [keyword, setKeyword] = useState('')
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({})
  const [selectedFitting, setSelectedFitting] = useState<InfoFitting | null>(null)

  useEffect(() => {
    let cancelled = false
    const loadData = async () => {
      setLoading(true)
      setError(null)
      try {
        const response = await unwrapContract(getFittings({ language }), 'fetch fittings failed')
        if (!cancelled) {
          setData(response)
          setSelectedFitting(null)
          setSelectedGroup('')
        }
      } catch {
        if (!cancelled) {
          setError(t('infoFittings.loadFailed'))
          setData(null)
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void loadData()
    return () => {
      cancelled = true
    }
  }, [language, t])

  const raceOptions = useMemo(() => {
    const map = new Map<string, string>()
    for (const item of data?.fittings ?? []) {
      map.set(String(item.race_id), item.race_name || `Race ${item.race_id}`)
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }))
  }, [data?.fittings])

  const groupOptions = useMemo(() => {
    return Array.from(
      new Set((data?.fittings ?? []).map((item) => item.group_name || 'Unknown'))
    ).sort((a, b) => a.localeCompare(b))
  }, [data?.fittings])

  const filtered = useMemo(() => {
    const lower = keyword.trim().toLowerCase()
    return (data?.fittings ?? [])
      .filter((item) => (selectedRace ? String(item.race_id) === selectedRace : true))
      .filter((item) => (selectedGroup ? (item.group_name || 'Unknown') === selectedGroup : true))
      .filter((item) => {
        if (!lower) return true
        return [item.name, item.ship_name, item.group_name].some((value) =>
          (value || '').toLowerCase().includes(lower)
        )
      })
  }, [data?.fittings, keyword, selectedGroup, selectedRace])

  const grouped = useMemo(() => {
    const map = new Map<string, InfoFitting[]>()
    for (const item of filtered) {
      const group = item.group_name || 'Unknown'
      if (!map.has(group)) map.set(group, [])
      map.get(group)?.push(item)
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]))
  }, [filtered])

  return (
    <section className="space-y-4">
      <PageHeader title={t('infoFittings.title')} />
      <PageSection className="flex flex-wrap items-center gap-2">
        <Select
          aria-label={t('infoFittings.allRaces')}
          selectedKey={String(selectedRace ?? '')}
          onSelectionChange={(key) => ((value) => setSelectedRace(value))(String(key))}
        >
          <SelectTrigger className="h-8">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem id="">{t('infoFittings.allRaces')}</SelectItem>
            {raceOptions.map((item) => (
              <SelectItem key={item.id} id={String(item.id ?? '')}>
                {item.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          aria-label={t('infoFittings.allGroups')}
          selectedKey={String(selectedGroup ?? '')}
          onSelectionChange={(key) => ((value) => setSelectedGroup(value))(String(key))}
        >
          <SelectTrigger className="h-8">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem id="">{t('infoFittings.allGroups')}</SelectItem>
            {groupOptions.map((group) => (
              <SelectItem key={group} id={String(group ?? '')}>
                {group}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          className="rounded border px-2 py-1 text-sm"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          placeholder={t('infoFittings.search')}
        />
      </PageSection>
      {loading ? <p className="text-sm">{t('infoFittings.loading')}</p> : null}
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {!loading && grouped.length === 0 ? (
        <p className="text-sm">{t('infoFittings.empty')}</p>
      ) : null}

      <div className="space-y-3">
        {grouped.map(([groupName, items]) => {
          const collapsed = collapsedGroups[groupName] ?? false
          return (
            <Collapsible
              key={groupName}
              isExpanded={!collapsed}
              onExpandedChange={(open) =>
                setCollapsedGroups((previous) => ({ ...previous, [groupName]: !open }))
              }
              className="rounded-lg border bg-card"
            >
              <CollapsibleTrigger className="flex w-full items-center justify-between px-3 py-2 text-left text-sm font-medium">
                <span>{groupName}</span>
                <span>{collapsed ? '+' : '-'}</span>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className="grid gap-2 px-3 pb-3 sm:grid-cols-2 lg:grid-cols-4">
                  {items.map((fit) => (
                    <Button
                      type="button"
                      key={`${fit.fitting_id}-${fit.character_id}`}
                      className="rounded border p-2 text-left text-sm hover:bg-muted/40"
                      onClick={() => setSelectedFitting(fit)}
                    >
                      <div className="font-medium">{fit.name}</div>
                      <div className="text-xs text-muted-foreground">{fit.ship_name}</div>
                    </Button>
                  ))}
                </div>
              </CollapsibleContent>
            </Collapsible>
          )
        })}
      </div>

      {selectedFitting ? (
        <PageSection>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-base font-semibold">{t('infoFittings.detail')}</h2>
            <Button
              type="button"
              className="rounded border px-2 py-1 text-xs"
              onClick={() => setSelectedFitting(null)}
            >
              {t('common.cancel')}
            </Button>
          </div>
          <p className="text-sm font-medium">{selectedFitting.name}</p>
          <p className="text-xs text-muted-foreground">{selectedFitting.ship_name}</p>
          <div className="mt-3 space-y-2">
            {(selectedFitting.slots ?? []).map((slot) => (
              <div key={slot.flag_name} className="rounded border p-2">
                <p className="text-xs font-medium">{slot.flag_text || slot.flag_name}</p>
                <ul className="mt-1 space-y-1">
                  {slot.items.map((item, idx) => (
                    <li key={`${item.type_id}-${idx}`} className="text-xs">
                      {item.type_name} {item.quantity > 1 ? `x${item.quantity}` : ''}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </PageSection>
      ) : null}
    </section>
  )
}
