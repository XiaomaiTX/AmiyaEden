import { shallowRef } from 'vue'

export interface DisplayLabels {
  wallet_label?: string
  hall_label?: string
}

// Independent of i18n and stores to avoid bootstrap dependency cycles.
export const labels = shallowRef<DisplayLabels>({})

export function syncDisplayLabels(value: DisplayLabels | null): void {
  labels.value = {
    wallet_label: value?.wallet_label?.trim() || undefined,
    hall_label: value?.hall_label?.trim() || undefined
  }
}

export function replaceDisplayLabels(message: string, locale: string): string {
  const defaults = locale.startsWith('en')
    ? { wallet: 'Balance', hall: 'Corporation Hall' }
    : { wallet: '余额', hall: '军团大厅' }
  // One pass only: inserted labels are plain text, never templates or markers.
  return message.replace(
    /\[\[(wallet|hall)\]\]/g,
    (_, key: 'wallet' | 'hall') => labels.value[`${key}_label`] || defaults[key]
  )
}
