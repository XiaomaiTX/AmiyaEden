import { ref, shallowRef } from 'vue'
import type { InfoShipResponse } from '@/api/generated/client'

export function useShipData(fetchShips: (id: number) => Promise<InfoShipResponse>) {
  const shipData = shallowRef<InfoShipResponse | null>(null)
  const loading = ref(false)
  const failed = ref(false)
  let requestId = 0

  async function loadShips(id: number) {
    const request = ++requestId
    loading.value = true
    failed.value = false
    shipData.value = null
    try {
      const data = await fetchShips(id)
      if (request === requestId) shipData.value = data
    } catch {
      if (request === requestId) failed.value = true
    } finally {
      if (request === requestId) loading.value = false
    }
  }

  return { shipData, loading, failed, loadShips }
}
