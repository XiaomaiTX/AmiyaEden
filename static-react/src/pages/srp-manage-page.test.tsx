import * as feedback from '@/feedback/service'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { SrpApplication, SrpApplicationPage, SrpPayoutInput } from '@/api/generated/client'
import { I18nProvider } from '@/i18n'
import { usePreferenceStore } from '@/stores'
import { SrpManagePage } from './srp-manage-page'

const listPath = '/api/v1/srp/applications'
const timestamp = '2026-11-24T12:00:00Z'

function application(
  id: number,
  character: string,
  review: SrpApplication['review_status'],
  payout: SrpApplication['payout_status']
): SrpApplication {
  return {
    id,
    user_id: id + 100,
    character_id: id + 200,
    character_name: character,
    killmail_id: id + 300,
    killmail_time: timestamp,
    ship_type_id: 587,
    ship_name: 'Rifter',
    solar_system_id: 30000142,
    corporation_id: 41,
    alliance_id: 0,
    note: '',
    recommended_amount: 50_000_000,
    final_amount: review === 'approved' ? 48_000_000 : 0,
    review_status: review,
    review_note: '',
    payout_status: payout,
    created_at: timestamp,
    updated_at: timestamp,
  }
}

const submitted = application(11, 'Awaiting Review', 'submitted', 'notpaid')
const approved = application(12, 'Awaiting Payout', 'approved', 'notpaid')
const paid = application(13, 'Already Paid', 'approved', 'paid')
const rejected = application(14, 'Declined Pilot', 'rejected', 'notpaid')
const rows = [submitted, approved, paid, rejected]
const payoutPath = `${listPath}/${approved.id}/payout`
const retryMessage = 'Synthetic payout service unavailable'

function json(data: unknown, status = 200, msg = '') {
  return new Response(JSON.stringify({ code: status, msg, data }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function mockSrpApi({
  failFirstPayout = false,
  holdFirstList,
}: {
  failFirstPayout?: boolean
  holdFirstList?: Promise<void>
} = {}) {
  const lists: URLSearchParams[] = []
  const payouts: SrpPayoutInput[] = []
  const unexpected: string[] = []
  let approvedRow = approved
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(String(input), 'http://localhost')
    const route = `${init?.method} ${url.pathname}`
    switch (url.origin === 'http://localhost' ? route : '') {
      case `GET ${listPath}`: {
        const params = url.searchParams
        const tab = params.get('tab')
        const snapshot = rows.map((row) => (row.id === approvedRow.id ? approvedRow : row))
        // The list API also allows an ungrouped request. Keep that response realistic
        // so the tab, rendering and payout regressions can be identified separately.
        let list: SrpApplication[]
        if (tab === 'pending')
          list = snapshot.filter((row) => row === submitted || row === approved)
        else if (tab === 'history')
          list = snapshot.filter((row) => row !== submitted && row !== approved)
        else if (tab === null) list = snapshot
        else return json(null, 400, `Unsupported SRP tab: ${tab}`)
        for (const key of ['review_status', 'payout_status'] as const) {
          const filter = params.get(key)
          if (filter) list = list.filter((row) => row[key] === filter)
        }
        lists.push(params)
        if (lists.length === 1) await holdFirstList
        return json({
          list,
          total: list.length,
          page: Number(params.get('current') ?? 1),
          pageSize: Number(params.get('size') ?? 20),
        } satisfies SrpApplicationPage)
      }
      case `GET ${listPath}/batch-payout-summary`:
        return json([])
      case 'GET /api/v1/operation-salary-rates':
        return json({
          recruitment: 4.25,
          welfare_delivery: 18,
          shop_delivery: 6.5,
          srp_payout: 2.5,
        })
      case `PUT ${payoutPath}`: {
        const payload: SrpPayoutInput = JSON.parse(String(init?.body))
        payouts.push(payload)
        if (failFirstPayout && payouts.length === 1) return json(null, 503, retryMessage)
        if (approvedRow.payout_status === 'paid') return json(null, 409, 'Already paid')
        approvedRow = { ...approvedRow, payout_status: 'paid', paid_at: timestamp }
        return json(approvedRow)
      }
      default:
        unexpected.push(`${route} (${url.origin})`)
        throw new Error(`Unexpected SRP fixture request: ${route}`)
    }
  })
  return { lists, payouts, unexpected }
}

function openPage() {
  return render(
    <I18nProvider>
      <SrpManagePage />
    </I18nProvider>
  )
}

function queryApplicationRow(row: SrpApplication) {
  // The row's accessible name is its killmail ID; locate its character by content.
  return screen
    .queryAllByRole('row')
    .find((element) => within(element).queryByText(row.character_name))
}

function getApplicationRow(row: SrpApplication) {
  const element = queryApplicationRow(row)
  expect(element, `${row.character_name} must be displayed in an application row`).toBeDefined()
  return element!
}

// The matrix below independently enforces where the action belongs. Here use the
// row's available action to observe the outgoing payout even while placement is broken.
async function findSinglePayoutButton() {
  await screen.findByText(submitted.character_name)
  const pendingRow = queryApplicationRow(approved)
  const pendingAction = pendingRow && within(pendingRow).queryByRole('button', { name: 'Payout' })
  if (pendingAction) return pendingAction
  fireEvent.click(screen.getByRole('tab', { name: 'History' }))
  await screen.findByText(approved.character_name)
  return within(getApplicationRow(approved)).getByRole('button', { name: 'Payout' })
}

beforeEach(() => usePreferenceStore.setState({ locale: 'en-US' }))
afterEach(() => vi.restoreAllMocks())

test('SRP tabs send the proper query and only offer actions for their eligible rows', async () => {
  const { lists, unexpected } = mockSrpApi()
  openPage()
  await screen.findByText(submitted.character_name)
  const waiting = within(getApplicationRow(submitted))
  expect(waiting.getByRole('button', { name: 'Approve' })).toBeEnabled()
  expect(waiting.queryByRole('button', { name: 'Payout' })).not.toBeInTheDocument()
  expect(screen.queryByText(paid.character_name)).not.toBeInTheDocument()
  expect(screen.queryByText(rejected.character_name)).not.toBeInTheDocument()
  const ready = queryApplicationRow(approved)
  expect.soft(ready && within(ready).queryByRole('button', { name: 'Payout' })).toBeEnabled()

  fireEvent.click(screen.getByRole('tab', { name: 'History' }))
  await screen.findByText(paid.character_name)
  expect(screen.queryByText(submitted.character_name)).not.toBeInTheDocument()
  expect.soft(screen.queryByText(approved.character_name)).not.toBeInTheDocument()
  for (const row of [paid, rejected]) {
    expect
      .soft(within(getApplicationRow(row)).queryAllByRole('button', { name: /^Payout/ }))
      .toEqual([])
  }
  expect(unexpected).toEqual([])
  expect(
    lists.map((query) => ['tab', 'review_status', 'payout_status'].map((key) => query.get(key)))
  ).toEqual([
    ['pending', null, null],
    ['history', null, null],
  ])
})

test('a slow pending response cannot replace the newer SRP history', async () => {
  let release!: () => void
  const holdFirstList = new Promise<void>((resolve) => {
    release = resolve
  })
  const { lists, unexpected } = mockSrpApi({ holdFirstList })
  openPage()
  try {
    await waitFor(() => expect(lists).toHaveLength(1))
    fireEvent.click(screen.getByRole('tab', { name: 'History' }))
    await screen.findByText(paid.character_name)
  } finally {
    await act(async () => {
      release()
    })
  }

  expect(unexpected).toEqual([])
  expect(getApplicationRow(paid)).toBeInTheDocument()
  expect(getApplicationRow(rejected)).toBeInTheDocument()
})

test('single SRP payout only writes on confirmation and retries explicitly in coin mode', async () => {
  const { lists, payouts, unexpected } = mockSrpApi({ failFirstPayout: true })
  const confirm = vi
    .spyOn(feedback, 'confirmAction')
    .mockResolvedValueOnce(false)
    .mockResolvedValue(true)
  openPage()
  const payout = await findSinglePayoutButton()
  const readsBeforePayout = lists.length
  fireEvent.click(payout)
  await waitFor(() => expect(confirm).toHaveBeenCalledOnce())
  const currentPayout = () =>
    within(getApplicationRow(approved)).getByRole('button', { name: 'Payout' })
  await waitFor(() => expect(currentPayout()).toBeEnabled())
  expect(payouts).toEqual([])

  fireEvent.click(currentPayout())
  expect(await screen.findByText(retryMessage)).toBeInTheDocument()
  expect(payouts).toHaveLength(1)
  expect(lists).toHaveLength(readsBeforePayout)
  expect(currentPayout()).toBeEnabled()
  fireEvent.click(currentPayout())
  await waitFor(() => expect(lists).toHaveLength(readsBeforePayout + 1))
  expect(screen.queryByText(retryMessage)).not.toBeInTheDocument()
  expect(unexpected).toEqual([])
  const coinPayout = { final_amount: 48_000_000, mode: 'fuxi_coin' }
  expect(payouts).toEqual([coinPayout, coinPayout])
})
