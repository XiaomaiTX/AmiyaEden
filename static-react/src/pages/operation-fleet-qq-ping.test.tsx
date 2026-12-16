import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type {
  FleetConfigRecord,
  FleetCreateInput,
  FleetQQPingInput,
  FleetQQPingPage,
  FleetRecord,
} from '@/api/generated/client'
import { I18nProvider, ensureLocaleLoaded } from '@/i18n'
import { usePreferenceStore, useSessionStore } from '@/stores'
import { OperationFleetDetailPage } from './operation-fleet-detail-page'
import { FleetQQPingPanel } from './operation-fleet-qq-ping-panel'
import { OperationFleetsPage } from './operation-fleets-page'

const starts = '2026-11-26T19:00:00Z'
const ends = '2026-11-26T20:00:00Z'
const fleet: FleetRecord = {
  id: 'fleet-1',
  title: 'Test fleet',
  description: '',
  importance: 'cta',
  pap_count: 1,
  fc_user_id: 42,
  fc_character_id: 101,
  fc_character_name: 'Test Pilot',
  start_at: starts,
  end_at: ends,
  created_at: starts,
  updated_at: starts,
  auto_srp_mode: 'disabled',
}
const empty = { list: [], total: 0, page: 1, pageSize: 20 }
const doctrine: FleetConfigRecord = {
  id: 7,
  name: 'Synthetic doctrine',
  description: '',
  created_by: 42,
  created_at: starts,
  updated_at: starts,
  fittings: [],
}
const qqPath = `/api/v1/operation/fleets/${fleet.id}/qq-ping`
const queued = { tasks: [{ task_id: 'task-1', status: 'queued', expires_at: ends }] }
const json = (data: unknown, httpStatus = 200) =>
  new Response(JSON.stringify({ code: 200, msg: '', data }), {
    status: httpStatus,
    headers: { 'Content-Type': 'application/json' },
  })
const rejected = (code: number, msg: string) =>
  new Response(JSON.stringify({ code, msg }), {
    status: code,
    headers: { 'Content-Type': 'application/json' },
  })

function qqHistory(
  url: URL,
  init: RequestInit | undefined,
  handle: (current: number, size: number) => Response
) {
  if (url.pathname !== qqPath) return
  if (init?.method !== 'GET') throw new Error(`Unexpected QQ history method: ${init?.method}`)
  const current = Number(url.searchParams.get('current'))
  const size = Number(url.searchParams.get('size'))
  if (
    !Number.isInteger(current) ||
    current < 1 ||
    current > 10_000 ||
    !Number.isInteger(size) ||
    size < 1 ||
    size > 100
  ) {
    return rejected(400, 'invalid_pagination')
  }
  return handle(current, size)
}

function mockFleetApi(
  overrides: (url: URL, request?: RequestInit) => Response | Promise<Response> | undefined
) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, request) => {
    const url = new URL(String(input), 'http://localhost')
    if (url.origin !== 'http://localhost') throw new Error(`Unexpected origin: ${url.origin}`)
    const response = overrides(url, request)
    if (response) return response
    const route = `${request?.method} ${url.pathname}`
    switch (route) {
      case 'GET /api/v1/operation/fleets':
      case 'GET /api/v1/operation/fleet-configs':
      case `GET /api/v1/operation/fleets/${fleet.id}/members-pap`:
        return json(empty)
      case 'GET /api/v1/sso/eve/characters':
        return json([{ character_id: 101, character_name: 'Test Pilot' }])
      case `GET /api/v1/operation/fleets/${fleet.id}/invites`:
        return json([])
      case `POST /api/v1/operation/fleets/${fleet.id}/refresh-esi`:
        return json(fleet)
      default:
        throw new Error(`Unexpected request: ${route}`)
    }
  })
}

function openPage(detail = false) {
  return render(
    <I18nProvider>
      <MemoryRouter initialEntries={[detail ? `/fleets/${fleet.id}` : '/fleets']}>
        <Routes>
          <Route path="/fleets/:id" element={<OperationFleetDetailPage />} />
          <Route path="/fleets" element={<OperationFleetsPage />} />
        </Routes>
      </MemoryRouter>
    </I18nProvider>
  )
}

async function fillCreateDialog() {
  fireEvent.click(await screen.findByRole('button', { name: 'Create Fleet' }))
  const dialog = within(await screen.findByRole('dialog'))
  fireEvent.change(dialog.getByRole('textbox', { name: 'Title' }), {
    target: { value: fleet.title },
  })
  fireEvent.click(dialog.getByRole('button', { name: /FC/ }))
  fireEvent.click(await screen.findByRole('option', { name: 'Test Pilot' }))
  fireEvent.change(dialog.getByLabelText(/Start At/), { target: { value: '2026-11-26T19:00' } })
  fireEvent.change(dialog.getByLabelText(/End At/), { target: { value: '2026-11-26T20:00' } })
  return {
    dialog,
    existingPing: dialog.getByRole('checkbox', { name: 'Send ping after create' }),
    qqPing: dialog.getByRole('checkbox', { name: 'Queue QQ Ping on creation' }),
  }
}

beforeEach(async () => {
  await ensureLocaleLoaded('en-US')
  usePreferenceStore.setState({ locale: 'en-US' })
  useSessionStore.setState({ roles: ['admin'] })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.useRealTimers()
  useSessionStore.getState().clearSession()
})

test('fleet creation leaves QQ off, preserves Webhook and defaults a selected doctrine to auto-approval', async () => {
  const requests: FleetCreateInput[] = []
  const fetch = mockFleetApi((url, init) => {
    if (url.pathname === '/api/v1/operation/fleet-configs' && init?.method === 'GET') {
      return json({ ...empty, list: [doctrine], total: 1 })
    }
    if (url.pathname === '/api/v1/operation/fleets' && init?.method === 'POST') {
      requests.push(JSON.parse(String(init.body)))
      return json(fleet)
    }
  })
  openPage()
  const { dialog, existingPing, qqPing } = await fillCreateDialog()
  expect(existingPing).toBeChecked()
  expect(qqPing).not.toBeChecked()
  fireEvent.click(dialog.getByRole('button', { name: /Fleet Config/ }))
  fireEvent.click(await screen.findByRole('option', { name: doctrine.name }))
  fireEvent.click(dialog.getByRole('button', { name: 'Confirm' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(requests).toEqual([
    expect.objectContaining({ send_ping: true, send_qq_ping: false, fleet_config_id: 7 }),
  ])
  expect(fetch.mock.calls.some(([url]) => String(url).includes('qq-ping'))).toBe(false)
  expect(requests[0].auto_srp_mode).toBe('auto_approve')
})

test('fleet configurations can load beyond the first page and retry without losing earlier choices', async () => {
  let attempts = 0
  mockFleetApi((url) => {
    if (url.pathname !== '/api/v1/operation/fleet-configs') return
    if (url.searchParams.get('current') === '1') {
      return json({ ...empty, list: [doctrine], total: 2 })
    }
    attempts += 1
    if (attempts === 1) return rejected(500, 'server_error')
    return json({ ...empty, page: 2, list: [{ ...doctrine, id: 8, name: 'Second doctrine' }], total: 2 })
  })
  openPage()
  fireEvent.click(await screen.findByRole('button', { name: 'Create Fleet' }))
  const dialog = within(await screen.findByRole('dialog'))
  fireEvent.click(await dialog.findByRole('button', { name: 'Load more fleet configurations' }))
  fireEvent.click(await dialog.findByRole('button', { name: 'Retry' }))
  await waitFor(() => expect(attempts).toBe(2))
  fireEvent.click(dialog.getByRole('button', { name: /Fleet Config/ }))
  expect(await screen.findByRole('option', { name: 'Second doctrine' })).toBeInTheDocument()
  expect(screen.getByRole('option', { name: doctrine.name })).toBeInTheDocument()
})

test('fleet creation keeps an Auto-SRP mode chosen before the doctrine', async () => {
  const requests: FleetCreateInput[] = []
  mockFleetApi((url, init) => {
    if (url.pathname === '/api/v1/operation/fleet-configs' && init?.method === 'GET') {
      return json({ ...empty, list: [doctrine], total: 1 })
    }
    if (url.pathname === '/api/v1/operation/fleets' && init?.method === 'POST') {
      requests.push(JSON.parse(String(init.body)))
      return json(fleet)
    }
  })
  openPage()
  const { dialog } = await fillCreateDialog()
  for (const mode of ['Submit Only', 'Disabled']) {
    fireEvent.click(dialog.getByRole('button', { name: /Auto SRP Mode/ }))
    fireEvent.click(await screen.findByRole('option', { name: mode }))
  }
  fireEvent.click(dialog.getByRole('button', { name: /Fleet Config/ }))
  fireEvent.click(await screen.findByRole('option', { name: doctrine.name }))
  fireEvent.click(dialog.getByRole('button', { name: 'Confirm' }))
  await waitFor(() => expect(requests).toHaveLength(1))
  expect(requests[0]).toEqual(
    expect.objectContaining({ fleet_config_id: 7, auto_srp_mode: 'disabled' })
  )
})

test('QQ rejection preserves the form and requires the user to opt out before resubmitting', async () => {
  const requests: FleetCreateInput[] = []
  mockFleetApi((url, init) => {
    if (url.pathname === '/api/v1/operation/fleets' && init?.method === 'POST') {
      const payload = JSON.parse(String(init.body)) as FleetCreateInput
      requests.push(payload)
      return payload.send_qq_ping ? rejected(409, 'no_targets') : json(fleet)
    }
  })
  openPage()
  const { dialog, existingPing, qqPing } = await fillCreateDialog()
  fireEvent.click(existingPing)
  fireEvent.click(qqPing)
  fireEvent.click(dialog.getByRole('button', { name: 'Confirm' }))
  expect(await dialog.findByRole('alert')).toHaveTextContent('No authorized QQ groups')
  expect(qqPing).toBeChecked()
  expect(requests).toEqual([expect.objectContaining({ send_ping: false, send_qq_ping: true })])

  fireEvent.click(qqPing)
  fireEvent.click(dialog.getByRole('button', { name: 'Confirm' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(requests).toHaveLength(2)
  expect(requests[1]).toMatchObject({ send_ping: false, send_qq_ping: false })
})

test('reports create-time QQ acceptance as queued, not delivered', async () => {
  mockFleetApi((url, init) => {
    if (url.pathname === '/api/v1/operation/fleets' && init?.method === 'POST') {
      return json({ ...fleet, qq_notification: { status: 'queued', task_count: 2 } })
    }
  })
  openPage()
  const { dialog, qqPing } = await fillCreateDialog()
  fireEvent.click(qqPing)
  fireEvent.click(dialog.getByRole('button', { name: 'Confirm' }))
  expect(await screen.findByText(/Fleet created. QQ Ping queued for 2/)).toBeInTheDocument()
})

test('manual QQ Ping is independent and retries the same UUID until explicitly reset', async () => {
  const bodies: FleetQQPingInput[] = []
  let rejectFirst: (reason: Error) => void = () => {
    throw new Error('The first request has not started')
  }
  const firstRequest = new Promise<Response>((_resolve, reject) => {
    rejectFirst = reject
  })
  let oldPings = 0
  mockFleetApi((url, init) => {
    if (url.pathname === `/api/v1/operation/fleets/${fleet.id}/ping` && init?.method === 'POST') {
      oldPings++
      return json(null)
    }
    if (url.pathname === qqPath && init?.method === 'POST') {
      bodies.push(JSON.parse(String(init.body)))
      return bodies.length === 1 ? firstRequest : json(queued, 202)
    }
    return qqHistory(url, init, (page, pageSize) => json({ ...empty, page, pageSize }))
  })
  openPage(true)
  const queueButton = await screen.findByRole('button', { name: 'Queue QQ Ping' })
  fireEvent.click(screen.getByRole('button', { name: 'Send Ping' }))
  expect(oldPings).toBe(1)
  expect(bodies).toHaveLength(0)

  fireEvent.click(queueButton)
  fireEvent.click(queueButton)
  expect(bodies).toHaveLength(1)
  expect(bodies[0].idempotency_key).toMatch(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i)
  rejectFirst(new TypeError('connection lost'))
  fireEvent.click(await screen.findByRole('button', { name: 'Retry QQ Ping request' }))
  expect(await screen.findByText(/Queue acceptance does not confirm delivery/)).toBeInTheDocument()
  expect(bodies).toEqual([bodies[0], bodies[0]])
  expect(queueButton).toBeDisabled()
  expect(oldPings).toBe(1)

  fireEvent.click(screen.getByRole('button', { name: 'Prepare another QQ Ping' }))
  expect(bodies).toHaveLength(2)
  fireEvent.click(screen.getByRole('button', { name: 'Queue QQ Ping' }))
  expect(await screen.findByText(/Queue acceptance does not confirm delivery/)).toBeInTheDocument()
  expect(bodies).toHaveLength(3)
  expect(bodies[2].idempotency_key).not.toBe(bodies[0].idempotency_key)
})

test('does not load or expose QQ actions when existing fleet management is unavailable', async () => {
  useSessionStore.setState({ roles: [] })
  const fetch = mockFleetApi(() => undefined)
  openPage(true)
  await screen.findByRole('heading', { name: fleet.title })
  expect(screen.queryByRole('button', { name: 'Queue QQ Ping' })).not.toBeInTheDocument()
  expect(fetch.mock.calls.some(([url]) => String(url).includes(qqPath))).toBe(false)
  expect(screen.getByRole('button', { name: 'Send Ping' })).toBeDisabled()
})

test('QQ history polls active results, pages with the API limit, and recovers on reload', async () => {
  vi.useFakeTimers()
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  const queries: Array<[number, number]> = []
  mockFleetApi((url, init) =>
    qqHistory(url, init, (page, pageSize) => {
      queries.push([page, pageSize])
      // The first visit to page two fails; the next explicit read succeeds.
      if (page === 2 && queries.length === 3) return rejected(503, 'unavailable')
      const row = {
        id: `task-${page}`,
        status: page === 2 ? 'unknown' : queries.length === 1 ? 'queued' : 'succeeded',
        reason: page === 2 ? 'ambiguous' : undefined,
        created_at: starts,
        expires_at: ends,
        group_id: 'secret-group',
        payload: 'secret-payload',
      }
      return json({
        list: [row],
        total: 101,
        page,
        pageSize,
      } satisfies FleetQQPingPage)
    })
  )
  await act(async () => {
    render(
      <I18nProvider>
        <FleetQQPingPanel fleetId={fleet.id} />
      </I18nProvider>
    )
  })
  const panel = within(screen.getByRole('region', { name: 'QQ Ping Results' }))
  expect(panel.getByText('Queued', { exact: true })).toBeInTheDocument()
  await act(async () => vi.advanceTimersByTimeAsync(5000))
  expect(panel.getByText('Succeeded', { exact: true })).toBeInTheDocument()
  await act(async () => vi.advanceTimersByTimeAsync(10_000))
  expect(queries).toEqual([
    [1, 100],
    [1, 100],
  ])

  await act(async () => fireEvent.click(panel.getByRole('button', { name: 'Next' })))
  const error = 'Could not load QQ Ping results. Reload to try again.'
  expect(panel.getByText(error)).toBeInTheDocument()
  expect(panel.queryByText('No QQ Ping results yet.')).not.toBeInTheDocument()
  await act(async () => fireEvent.click(panel.getByRole('button', { name: 'Reload QQ results' })))
  expect(panel.queryByText(error)).not.toBeInTheDocument()
  expect(panel.getByText('Result uncertain')).toBeInTheDocument()
  expect(panel.queryByText(/secret-/)).not.toBeInTheDocument()
  expect(queries).toEqual([
    [1, 100],
    [1, 100],
    [2, 100],
    [2, 100],
  ])
})
