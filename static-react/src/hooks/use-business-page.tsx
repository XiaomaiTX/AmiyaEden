import { useEffect, useMemo, useState } from 'react'
import { useI18n } from '@/i18n'

export function useInfoLanguage() {
  const { locale } = useI18n()
  return locale.startsWith('zh') ? 'zh' : 'en'
}

// A memoized request doubles as the key: never render the previous query under new filters.
export function useBusinessPage<T>(request: (() => Promise<T>) | null) {
  const [revision, setRevision] = useState(0)
  const key = useMemo(() => ({ request, revision }), [request, revision])
  const [result, setResult] = useState<{
    key: typeof key
    data?: T
    failed: boolean
  }>()
  useEffect(() => {
    if (!key.request) return
    let current = true
    void key.request().then(
      (data) => {
        if (current) setResult({ key, data, failed: false })
      },
      () => {
        if (current) setResult({ key, failed: true })
      }
    )
    return () => {
      current = false
    }
  }, [key])
  const active = result?.key === key ? result : undefined
  return {
    data: active?.data,
    loading: Boolean(request && !active),
    failed: !!active?.failed,
    retry: () => setRevision((value) => value + 1),
  }
}
