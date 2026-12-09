import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { I18nProvider } from '@/i18n'
import { usePreferenceStore } from '@/stores'
import {
  createCorporationRepayment,
  getCorporationDebt,
  getCorporationLedgerSummary,
  listCorporationDebts,
  reverseCorporationRepayment,
  type CorporationDebt,
} from '@/api/generated/client'
import { SystemCorporationLedgerPage } from './system-corporation-ledger-page'

vi.mock('@/api/generated/client', async (original) => ({
  ...(await original<typeof import('@/api/generated/client')>()),
  getCorporationLedgerSummary: vi.fn(),
  listCorporationDebts: vi.fn(),
  getCorporationDebt: vi.fn(),
  createCorporationRepayment: vi.fn(),
  reverseCorporationRepayment: vi.fn(),
}))
vi.mock('@/feedback', () => ({ notifySuccess: vi.fn() }))

const debt: CorporationDebt = {
  id: 7,
  user_id: 2,
  manager_name: 'Manager Two',
  amount: 1000,
  repaid: 300,
  outstanding: 700,
  business_date: '2026-12-07',
  reason: 'Sale proceeds',
  operator_id: 1,
  operator_name: 'Bookkeeper',
  created_at: '2026-12-07T00:00:00Z',
  reversed_by: 0,
  reversed_by_name: '',
  reversal_reason: '',
}
const summary = {
  totals: { debt: 1000, repaid: 300, outstanding: 700 },
  managers: [
    { user_id: 2, manager_name: 'Manager Two', debt: 1000, repaid: 300, outstanding: 700 },
  ],
}
const repayment = { ...debt, id: 8, amount: 300, reason: 'First return' }
beforeEach(() => {
  vi.resetAllMocks()
  usePreferenceStore.setState({ locale: 'zh-CN' })
  vi.mocked(getCorporationLedgerSummary).mockResolvedValue({ code: 200, msg: '', data: summary })
  vi.mocked(listCorporationDebts).mockResolvedValue({
    code: 200,
    msg: '',
    data: { list: [debt], total: 1, page: 1, pageSize: 200 },
  })
  vi.mocked(getCorporationDebt).mockResolvedValue({
    code: 200,
    msg: '',
    data: { debt, list: [repayment], total: 1, page: 1, pageSize: 200 },
  })
})
function open() {
  return render(
    <MemoryRouter>
      <I18nProvider>
        <SystemCorporationLedgerPage />
      </I18nProvider>
    </MemoryRouter>
  )
}
async function openRepayment() {
  fireEvent.click(await screen.findByRole('button', { name: '查看明细' }))
  fireEvent.click(await screen.findByRole('button', { name: '登记还款' }))
  const amount = await screen.findByLabelText('金额（ISK）')
  fireEvent.change(amount, { target: { value: '200.29' } })
  fireEvent.change(screen.getByLabelText('原因'), { target: { value: 'Second return' } })
}

test('manager filtering requests a new page while retaining global totals', async () => {
  open()
  await screen.findByRole('button', { name: '查看明细' })
  fireEvent.click(screen.getByRole('button', { name: 'Manager Two' }))
  await waitFor(() =>
    expect(listCorporationDebts).toHaveBeenLastCalledWith({ page: 1, page_size: 200, user_id: 2 })
  )
  expect(screen.getByText('全局欠款总额').parentElement).toHaveTextContent('1,000.00')
})

test('repayment sends business fields, prevents concurrent submits, then refreshes detail and totals', async () => {
  let finish!: (value: { code: 200; msg: string; data: null }) => void
  vi.mocked(createCorporationRepayment).mockReturnValue(
    new Promise((resolve) => {
      finish = resolve
    })
  )
  open()
  await openRepayment()
  const save = screen.getByRole('button', { name: '保存' })
  fireEvent.click(save)
  fireEvent.submit(save.closest('form')!)
  expect(createCorporationRepayment).toHaveBeenCalledTimes(1)
  expect(createCorporationRepayment).toHaveBeenCalledWith(7, {
    amount: 200.29,
    reason: 'Second return',
    business_date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    request_id: expect.any(String),
  })
  finish({ code: 200, msg: '', data: null })
  await waitFor(() => expect(getCorporationLedgerSummary).toHaveBeenCalledTimes(2))
  await waitFor(() => expect(getCorporationDebt).toHaveBeenCalledTimes(2))
  expect(await screen.findByRole('button', { name: '登记还款' })).toBeEnabled()
})

test('failed repayment shows a localized error and retries with the same request ID', async () => {
  vi.mocked(createCorporationRepayment)
    .mockRejectedValueOnce(new Error('corporationLedger.errors.overpayment'))
    .mockResolvedValue({ code: 200, msg: '', data: null })
  open()
  await openRepayment()
  fireEvent.click(screen.getByRole('button', { name: '保存' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('还款金额超过该笔欠款的尚欠金额')
  fireEvent.click(screen.getByRole('button', { name: '保存' }))
  await waitFor(() => expect(createCorporationRepayment).toHaveBeenCalledTimes(2))
  expect(vi.mocked(createCorporationRepayment).mock.calls[0]).toEqual(
    vi.mocked(createCorporationRepayment).mock.calls[1]
  )
})

test('reversal submits a reason against the selected repayment and preserves the detail flow', async () => {
  vi.mocked(reverseCorporationRepayment).mockResolvedValue({ code: 200, msg: '', data: null })
  open()
  fireEvent.click(await screen.findByRole('button', { name: '查看明细' }))
  const dialog = await screen.findByRole('dialog')
  await within(dialog).findByText('First return')
  fireEvent.click(
    within(dialog)
      .getAllByRole('button', { name: '冲销' })
      .find((button) => !button.hasAttribute('disabled'))!
  )
  fireEvent.change(await screen.findByLabelText('冲销原因'), { target: { value: 'Wrong payment' } })
  fireEvent.click(screen.getByRole('button', { name: '保存' }))
  await waitFor(() =>
    expect(reverseCorporationRepayment).toHaveBeenCalledWith(8, { reason: 'Wrong payment' })
  )
  await screen.findByRole('button', { name: '登记还款' })
})
