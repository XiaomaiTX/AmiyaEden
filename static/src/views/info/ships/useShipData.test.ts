import assert from 'node:assert/strict'
import test from 'node:test'
import { useShipData } from './useShipData'

const result = { total_ships: 1, flyable_ships: 1, ships: [] }

test('a stale failure does not end a newer ship request', async () => {
  let finish!: (value: typeof result) => void
  const second = new Promise<typeof result>((resolve) => {
    finish = resolve
  })
  const state = useShipData((id) => (id === 1 ? Promise.reject(new Error('offline')) : second))
  const a = state.loadShips(1)
  const b = state.loadShips(2)
  await a
  assert.equal(state.loading.value, true)
  assert.equal(state.failed.value, false)
  finish(result)
  await b
  assert.equal(state.shipData.value, result)
  assert.equal(state.loading.value, false)
})

test('late ship data cannot overwrite a new character error; retry clears the error', async () => {
  let finish!: (value: typeof result) => void
  const first = new Promise<typeof result>((resolve) => {
    finish = resolve
  })
  const state = useShipData((id) => (id === 1 ? first : Promise.reject(new Error('offline'))))
  const a = state.loadShips(1)
  await state.loadShips(2)
  finish(result)
  await a
  assert.equal(state.failed.value, true)
  assert.equal(state.shipData.value, null)
  await state.loadShips(1)
  assert.equal(state.failed.value, false)
  assert.equal(state.shipData.value, result)
  const pending = state.loadShips(2)
  assert.equal(state.shipData.value, null)
  await pending
})
