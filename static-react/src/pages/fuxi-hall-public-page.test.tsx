import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useFeedbackStore } from '@/feedback/store'
import { FuxiHallPublicPage } from '@/pages/fuxi-hall-public-page'
import { I18nProvider } from '@/i18n'
import { useSessionStore } from '@/stores'
import { getHall, listHallCards, updateHallCard, updateHallOwnCard } from '@/api/generated/client'
import type { HallCard } from '@/api/generated/client'

vi.mock('@/api/generated/client', () => ({
  createCard: vi.fn(),
  getHall: vi.fn(),
  listHallCards: vi.fn(),
  updateHallCard: vi.fn(),
  updateHallOwnCard: vi.fn(),
}))
vi.mock('@/components/rich-text-editor', () => ({
  RichTextEditor: ({
    value,
    onChange,
    ariaLabel,
  }: {
    value: string
    onChange: (value: string) => void
    ariaLabel: string
  }) => (
    <textarea
      aria-label={ariaLabel}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
}))

const card: HallCard = {
  id: 1,
  page_key: 'hall-of-fame',
  nickname: 'Alpha',
  main_character_id: 10,
  main_character_name: 'Main',
  qq: '',
  avatar_image: '',
  contributions: { corp_pap: 0, fleets: 0, welfare: 0, srp: 0, recruitment: 0, mentoring: 0 },
  contributions_updated_at: null,
  title_tags: ['Director'],
  description_html: '<p>Bio</p>',
  accent_color: '#3b82f6',
  avatar_shape: 'circle',
  font_scale: 14,
  visible: true,
  floor_key: 'top',
  is_current_management: true,
  tenure_months: 26,
  can_edit: true,
  sort_order: 1,
  created_at: '',
  updated_at: '',
}
const hall = (cards: HallCard[]) => ({
  code: 200 as const,
  msg: 'ok',
  data: {
    page: {
      id: 1,
      page_key: 'hall-of-fame' as const,
      title: '伏羲名人堂',
      subtitle: '',
      description_html: '',
      floors: [
        { key: 'top', name: '', capacity: 8 },
        { key: 'first', name: '一楼', capacity: 33 },
      ],
    },
    cards,
  },
})
beforeEach(() => {
  vi.clearAllMocks()
  useFeedbackStore.setState({ toasts: [] })
  useSessionStore.getState().setSessionSnapshot({ roles: ['user'] })
  vi.mocked(getHall).mockResolvedValue(
    hall([
      card,
      {
        ...card,
        id: 2,
        nickname: 'Beta',
        floor_key: 'first',
        can_edit: false,
        is_current_management: false,
        tenure_months: null,
      },
    ])
  )
})

test('groups cards by configured floors and displays management and cumulative tenure', async () => {
  render(
    <I18nProvider>
      <FuxiHallPublicPage />
    </I18nProvider>
  )
  const top = await screen.findByRole('region', { name: '顶楼' })
  expect(within(top).getByText('Alpha')).toBeInTheDocument()
  expect(within(top).queryByText('Beta')).not.toBeInTheDocument()
  expect(within(top).getByText('在职管理')).toBeInTheDocument()
  expect(screen.getByText(/2年2个月/)).toBeInTheDocument()
  expect(screen.getByText(/暂无记录/)).toBeInTheDocument()
  expect(screen.getAllByRole('button', { name: '编辑我的卡片' })).toHaveLength(1)
  expect(screen.queryByRole('button', { name: '编辑' })).not.toBeInTheDocument()
})

test('opens a configured floor from the banner without changing routes', async () => {
  const user = userEvent.setup()
  render(
    <I18nProvider>
      <FuxiHallPublicPage />
    </I18nProvider>
  )
  const floor = await screen.findByRole('region', { name: '一楼' })
  const scroll = vi.fn()
  floor.scrollIntoView = scroll
  await user.click(
    within(screen.getByRole('navigation', { name: '楼层导览' })).getByRole('button', {
      name: '一楼',
    })
  )
  expect(floor).toHaveFocus()
  expect(scroll).toHaveBeenCalledWith({ block: 'start' })
})

test('self edit submits owner presentation fields and retains draft on failure', async () => {
  const user = userEvent.setup()
  vi.mocked(updateHallOwnCard)
    .mockResolvedValueOnce({ code: 400, msg: 'fuxiHall.errors.denied', data: null })
    .mockResolvedValueOnce({
      code: 200,
      msg: 'ok',
      data: { ...card, nickname: 'New name', description_html: '<p>New bio</p>' },
    })
  render(
    <I18nProvider>
      <FuxiHallPublicPage />
    </I18nProvider>
  )
  await user.click(await screen.findByRole('button', { name: '编辑我的卡片' }))
  const dialog = await screen.findByRole('dialog')
  await user.clear(within(dialog).getByLabelText('昵称'))
  await user.type(within(dialog).getByLabelText('昵称'), 'New name')
  await user.clear(within(dialog).getByRole('textbox', { name: '成员简介（富文本）' }))
  await user.type(
    within(dialog).getByRole('textbox', { name: '成员简介（富文本）' }),
    '<p>New bio</p>'
  )
  await user.type(within(dialog).getByRole('textbox', { name: '头衔' }), 'FC{Enter}')
  await user.clear(within(dialog).getByLabelText('字体大小'))
  await user.type(within(dialog).getByLabelText('字体大小'), '16')
  await user.click(within(dialog).getByRole('button', { name: '保存' }))
  expect(await within(dialog).findByRole('alert')).toHaveTextContent('只能编辑')
  expect(within(dialog).getByLabelText('昵称')).toHaveValue('New name')
  expect(updateHallOwnCard).toHaveBeenCalledWith(1, {
    nickname: 'New name',
    description_html: '<p>New bio</p>',
    title_tags: ['Director', 'FC'],
    accent_color: '#3b82f6',
    avatar_shape: 'circle',
    font_scale: 16,
  })
  vi.mocked(getHall).mockResolvedValueOnce(hall([{ ...card, nickname: 'New name' }]))
  await user.click(within(dialog).getByRole('button', { name: '保存' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(await screen.findByText('New name')).toBeInTheDocument()
})

test('self edit reloads the card so it keeps titles an admin added after the page loaded', async () => {
  const user = userEvent.setup()
  render(
    <I18nProvider>
      <FuxiHallPublicPage />
    </I18nProvider>
  )
  const edit = await screen.findByRole('button', { name: '编辑我的卡片' })
  vi.mocked(getHall).mockResolvedValueOnce(hall([{ ...card, title_tags: ['Director', 'FC'] }]))
  await user.click(edit)
  const dialog = await screen.findByRole('dialog')
  expect(within(dialog).getByRole('button', { name: 'FC ×' })).toBeInTheDocument()
  expect(getHall).toHaveBeenCalledTimes(2)
})

test('owner cannot add more than 12 titles', async () => {
  const user = userEvent.setup()
  const titles = Array.from({ length: 12 }, (_, index) => `T${index}`)
  vi.mocked(getHall).mockResolvedValue(hall([{ ...card, title_tags: titles }]))
  render(
    <I18nProvider>
      <FuxiHallPublicPage />
    </I18nProvider>
  )
  await user.click(await screen.findByRole('button', { name: '编辑我的卡片' }))
  const dialog = await screen.findByRole('dialog')
  await user.type(within(dialog).getByRole('textbox', { name: '头衔' }), 'Extra{Enter}')
  expect(within(dialog).getByRole('alert')).toHaveTextContent('头衔最多 12 个')
  expect(within(dialog).queryByRole('button', { name: 'Extra ×' })).not.toBeInTheDocument()
})

test('current management owner cannot remove the last title', async () => {
  const user = userEvent.setup()
  render(
    <I18nProvider>
      <FuxiHallPublicPage />
    </I18nProvider>
  )
  await user.click(await screen.findByRole('button', { name: '编辑我的卡片' }))
  const dialog = await screen.findByRole('dialog')
  await user.click(within(dialog).getByRole('button', { name: 'Director ×' }))
  await user.click(within(dialog).getByRole('button', { name: '保存' }))
  expect(within(dialog).getByRole('alert')).toHaveTextContent('在职管理至少需要一个头衔')
  expect(updateHallOwnCard).not.toHaveBeenCalled()
})

test('owner cancels the inline popup without saving or editing admin-only fields', async () => {
  const user = userEvent.setup()
  render(
    <I18nProvider>
      <FuxiHallPublicPage />
    </I18nProvider>
  )
  await user.click(await screen.findByRole('button', { name: '编辑我的卡片' }))
  const dialog = await screen.findByRole('dialog')
  expect(within(dialog).getByLabelText('强调色')).toHaveValue('#3b82f6')
  expect(within(dialog).getByLabelText('字体大小')).toHaveValue(14)
  expect(within(dialog).queryByLabelText('主角色名称')).not.toBeInTheDocument()
  expect(within(dialog).queryByLabelText('带队')).not.toBeInTheDocument()
  expect(within(dialog).queryByRole('checkbox')).not.toBeInTheDocument()
  await user.clear(within(dialog).getByLabelText('昵称'))
  await user.type(within(dialog).getByLabelText('昵称'), 'Unsaved')
  await user.click(within(dialog).getByRole('button', { name: '取消' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByText('Alpha')).toBeInTheDocument()
  expect(screen.queryByText('Unsaved')).not.toBeInTheDocument()
  expect(updateHallOwnCard).not.toHaveBeenCalled()
})

test('admins open the full editor on every card with the management copy', async () => {
  const user = userEvent.setup()
  useSessionStore.getState().setSessionSnapshot({ roles: ['admin'] })
  vi.mocked(listHallCards).mockResolvedValue({
    code: 200,
    msg: 'ok',
    data: [
      {
        ...card,
        id: 2,
        nickname: 'Beta',
        floor_key: 'first',
        is_current_management: false,
        title_tags: [],
        contribution_offsets: {
          corp_pap: 0,
          fleets: 3,
          welfare: 0,
          srp: 0,
          recruitment: 0,
          mentoring: 0,
        },
      },
    ],
  })
  vi.mocked(updateHallCard).mockResolvedValue({ code: 200, msg: 'ok', data: card })
  render(
    <I18nProvider>
      <FuxiHallPublicPage />
    </I18nProvider>
  )
  expect(await screen.findAllByRole('button', { name: '编辑' })).toHaveLength(2)
  expect(screen.queryByRole('button', { name: '编辑我的卡片' })).not.toBeInTheDocument()
  const beta = screen.getByRole('region', { name: '一楼' })
  await user.click(within(beta).getByRole('button', { name: '编辑' }))
  const dialog = await screen.findByRole('dialog')
  expect(within(dialog).getByLabelText('主角色名称')).toHaveValue('Main')
  expect(within(dialog).getByLabelText('带队')).toHaveValue(3)
  await user.type(within(dialog).getByLabelText('昵称'), '{Enter}')
  expect(updateHallCard).not.toHaveBeenCalled()
  await user.click(within(dialog).getByRole('button', { name: '保存' }))
  await waitFor(() =>
    expect(updateHallCard).toHaveBeenCalledWith(
      2,
      expect.objectContaining({
        nickname: 'Beta',
        floor_key: 'first',
        contribution_offsets: { fleets: 3, welfare: 0, srp: 0, recruitment: 0, mentoring: 0 },
      })
    )
  )
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(updateHallOwnCard).not.toHaveBeenCalled()
})

test('admin edit load failure shows a toast instead of the page-load banner', async () => {
  const user = userEvent.setup()
  useSessionStore.getState().setSessionSnapshot({ roles: ['admin'] })
  vi.mocked(listHallCards).mockResolvedValue({ code: 200, msg: 'ok', data: [] })
  render(
    <I18nProvider>
      <FuxiHallPublicPage />
    </I18nProvider>
  )
  const [edit] = await screen.findAllByRole('button', { name: '编辑' })
  await user.click(edit)
  await waitFor(() =>
    expect(useFeedbackStore.getState().toasts).toEqual([
      expect.objectContaining({ type: 'error', message: '卡片不存在，请刷新列表。' }),
    ])
  )
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})
