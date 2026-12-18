import { StatCard } from '@/components/ui/page-layout'
import { useI18n } from '@/i18n'
import { formatIskSmart } from '@/lib/isk'
import { humanizeNumber } from '@/lib/format'
import type { DashboardCards } from '@/api/generated/client'

interface DashboardCardListProps {
  cards?: DashboardCards
}

interface CardItem {
  key: string
  label: string
  value: number
  decimals: number
  description: string
}

const numberFormatter = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
})

function formatCardValue(value: number, decimals: number): string {
  return numberFormatter.format(Number(value.toFixed(decimals)))
}

export function DashboardCardList({ cards }: DashboardCardListProps) {
  const { t } = useI18n()

  const items: CardItem[] = [
    {
      key: 'eveWallet',
      label: t('dashboardConsole.cards.eveWalletBalance'),
      value: cards?.eve_wallet_balance ?? 0,
      decimals: 2,
      description: formatIskSmart(cards?.eve_wallet_balance ?? 0),
    },
    {
      key: 'skillPoints',
      label: t('dashboardConsole.cards.eveSkillPoints'),
      value: cards?.eve_skill_points ?? 0,
      decimals: 0,
      description: humanizeNumber(cards?.eve_skill_points ?? 0),
    },
    {
      key: 'systemWallet',
      label: t('dashboardConsole.cards.systemWallet'),
      value: cards?.system_wallet_balance ?? 0,
      decimals: 2,
      description: '',
    },
    {
      key: 'alliancePap',
      label: t('dashboardConsole.cards.currentAlliancePap'),
      value: cards?.alliance_pap ?? 0,
      decimals: 1,
      description: '',
    },
  ]

  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {items.map((item) => (
        <StatCard
          key={item.key}
          label={item.label}
          value={formatCardValue(item.value, item.decimals)}
          description={item.description}
        />
      ))}
    </div>
  )
}
