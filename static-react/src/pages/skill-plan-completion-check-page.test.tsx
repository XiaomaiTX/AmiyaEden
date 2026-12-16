import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { SkillPlanCompletionCheckPage } from './skill-plan-completion-check-page'

const api = vi.hoisted(() => ({ personal: vi.fn(), save: vi.fn() }))
vi.mock('@/api/generated/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/generated/client')>()),
  listMyEveCharacters: async () => ({ code: 200, data: [] }),
  getSkillPlanCheckSelection: async () => ({ code: 200, data: { character_ids: [] } }),
  getSkillPlanCheckPlanSelection: async () => ({ code: 200, data: { plan_ids: [201, 999] } }),
  listSkillPlans: async ({ current }: { current: number }) => ({
    code: 200,
    data: {
      total: 201,
      list: Array.from({ length: current === 1 ? 200 : 1 }, (_, index) => {
        const id = (current - 1) * 200 + index + 1
        return { id, title: `Plan ${id}`, plan_scope: 'corp' }
      }),
    },
  }),
  listPersonalSkillPlans: api.personal,
  saveSkillPlanCheckPlanSelection: api.save,
}))

it('preserves selections beyond page one and requires explicit removal after successful verification', async () => {
  api.personal
    .mockRejectedValueOnce(new Error())
    .mockResolvedValue({ code: 200, data: { list: [], total: 0 } })
  api.save.mockResolvedValue({ code: 200, data: { plan_ids: [201] } })
  render(<SkillPlanCompletionCheckPage />)
  const retry = await screen.findByRole('button', { name: '重试' })
  const choose = screen.getByRole('button', { name: '选择规划' })
  expect(choose).toBeDisabled()
  expect(screen.queryByText(/#999/)).not.toBeInTheDocument()
  fireEvent.click(retry)
  expect(await screen.findByText(/Plan 201/)).toBeInTheDocument()
  fireEvent.click(choose)
  const dialog = within(await screen.findByRole('dialog'))
  const save = dialog.getByRole('button', { name: '确认' })
  expect(save).toBeDisabled()
  fireEvent.click(dialog.getByRole('checkbox', { name: /#999/ }))
  fireEvent.click(save)
  await waitFor(() => expect(api.save).toHaveBeenCalledExactlyOnceWith({ plan_ids: [201] }))
})
