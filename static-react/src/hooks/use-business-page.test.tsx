import { act, renderHook, waitFor } from '@testing-library/react'
import { useBusinessPage } from './use-business-page'

test('hides previous data on failure, retry and reopening the same request', async () => {
  const first = vi
    .fn<() => Promise<number>>()
    .mockResolvedValueOnce(10)
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce(20)
  const { result, rerender } = renderHook(
    (active: boolean) => useBusinessPage(active ? first : null),
    { initialProps: true }
  )
  await waitFor(() => expect(result.current.data).toBe(10))
  rerender(false)
  expect(result.current.loading).toBe(false)
  rerender(true)
  expect(result.current.data).toBeUndefined()
  await waitFor(() => expect(result.current.failed).toBe(true))
  act(() => result.current.retry())
  expect(result.current.failed).toBe(false)
  await waitFor(() => expect(result.current.data).toBe(20))
})

test('late failures cannot replace a newer page', async () => {
  let reject!: () => void
  const slow = () =>
    new Promise<number>((_, fail) => {
      reject = () => fail(new Error())
    })
  const { result, rerender } = renderHook(
    (request: () => Promise<number>) => useBusinessPage(request),
    { initialProps: slow }
  )
  rerender(async () => 2)
  await waitFor(() => expect(result.current.data).toBe(2))
  await act(async () => reject())
  expect(result.current.data).toBe(2)
  expect(result.current.failed).toBe(false)
})
