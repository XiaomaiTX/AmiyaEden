import { fireEvent, render, screen, within } from '@testing-library/react'
import { RichTextEditor } from '@/components/rich-text-editor'
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar'

it('reserves Ctrl+B for the focused editor, IME and handled shortcuts', () => {
  const toggle = vi.fn()
  render(
    <SidebarProvider onOpenChange={toggle}>
      <SidebarInset>
        <main>
          <input />
          <textarea />
          <div contentEditable suppressContentEditableWarning>
            <span>Editable</span>
          </div>
          <button onKeyDown={(event) => event.preventDefault()}>Handled</button>
        </main>
      </SidebarInset>
    </SidebarProvider>
  )
  const shortcut = { key: 'b', ctrlKey: true }
  for (const target of [
    ...screen.getAllByRole('textbox'),
    screen.getByText('Editable'),
    screen.getByText('Handled'),
  ]) {
    fireEvent.keyDown(target, shortcut)
  }
  fireEvent.keyDown(screen.getByRole('main'), { ...shortcut, isComposing: true })
  expect(toggle).not.toHaveBeenCalled()
  fireEvent.keyDown(screen.getByRole('main'), shortcut)
  expect(toggle).toHaveBeenCalledOnce()
})

it('shows active marks, validates the address in the named dialog and cancels without editing', async () => {
  const onChange = vi.fn()
  render(
    <RichTextEditor value="<p><strong>Example</strong></p>" ariaLabel="Body" onChange={onChange} />
  )
  expect(await screen.findByRole('button', { name: '加粗' })).toHaveAttribute(
    'aria-pressed',
    'true'
  )
  expect(screen.getByRole('button', { name: '撤销' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: '链接' }))
  const dialog = within(await screen.findByRole('dialog', { name: '链接地址' }))
  fireEvent.change(dialog.getByRole('textbox'), { target: { value: 'not a URL' } })
  fireEvent.click(dialog.getByRole('button', { name: '链接' }))
  expect(dialog.getByRole('alert')).toHaveTextContent('HTTPS')
  fireEvent.click(dialog.getByRole('button', { name: '取消' }))
  expect(onChange).not.toHaveBeenCalled()
})
