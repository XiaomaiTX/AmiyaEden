import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { updateAdminSystem } from '@/api/generated/client'
import { I18nProvider } from '@/i18n'
import { useSessionStore } from '@/stores'
import { DashboardGalaxyRegistryPage } from './dashboard-galaxy-registry-page'

vi.mock('@/api/generated/client', async (original) => {
  const system = {
    id: 1,
    system_config_id: 1,
    solar_system_name: 'Jita',
    min_bounty_amount: 100,
    status: 'idle',
    note: '',
    is_enabled: true,
  }
  const response = (data: unknown) => vi.fn().mockResolvedValue({ code: 200, msg: '', data })
  return {
    ...(await original<typeof import('@/api/generated/client')>()),
    listSystems: response({ items: [system], summary: {} }),
    listAdminSystems: response([system]),
    listAdminEntries: response({ list: [], total: 0 }),
    listMyEntries: response({ list: [], total: 0 }),
    getAdminAnalytics: response({ recent_7d: {}, recent_30d: {} }),
    updateAdminSystem: response(system),
  }
})

beforeEach(() => {
  useSessionStore.getState().setSessionSnapshot({ isLoggedIn: true, roles: ['super_admin'] })
  render(
    <I18nProvider>
      <DashboardGalaxyRegistryPage />
    </I18nProvider>
  )
})

test('shows local offset and the corresponding EVE UTC end time', async () => {
  fireEvent.click(await screen.findByRole('button', { name: '登记' }))
  const input = screen.getByLabelText(/预计结束时间 · 本地时间 \(UTC[+-]/)
  fireEvent.change(input, { target: { value: '2026-12-15T14:25' } })
  const utc = new Date('2026-12-15T14:25').toISOString().slice(0, 16).replace('T', ' ')
  expect(input).toHaveAccessibleDescription(`EVE UTC: ${utc}`)
})

test('keeps an empty minimum bounty editable and accepts explicit zero', async () => {
  await screen.findByText('Jita')
  fireEvent.click(screen.getByRole('tab', { name: '管理员' }))
  const input = await screen.findByRole('spinbutton', { name: /最低赏金 · Jita/ })
  fireEvent.change(input, { target: { value: '' } })
  expect(input).toHaveValue(null)
  fireEvent.click(screen.getByRole('button', { name: '保存' }))
  expect(updateAdminSystem).not.toHaveBeenCalled()
  fireEvent.change(input, { target: { value: '0' } })
  fireEvent.click(screen.getByRole('button', { name: '保存' }))
  await waitFor(() =>
    expect(updateAdminSystem).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ min_bounty_amount: 0 })
    )
  )
})
