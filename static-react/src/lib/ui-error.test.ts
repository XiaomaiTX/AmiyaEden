import { getErrorMessage } from './ui-error'

test('uses localized feedback for bare HTTP statuses but preserves actionable details', () => {
  expect(getErrorMessage(new Error('Request failed: 503'), '加载失败')).toBe('加载失败')
  expect(getErrorMessage(null, 'Retry')).toBe('Retry')
  expect(getErrorMessage(new Error('余额不足'), '操作失败')).toBe('余额不足')
})
