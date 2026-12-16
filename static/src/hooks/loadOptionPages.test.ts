import assert from 'node:assert/strict'
import test from 'node:test'
import { loadOptionPages } from './loadOptionPages'

for (const size of [100, 200]) {
  test(`candidate ${size + 1} survives pagination`, async () => {
    const calls: number[] = []
    const options = await loadOptionPages(async (page) => {
      calls.push(page)
      return {
        total: size + 1,
        list: page === 1 ? Array.from({ length: size }, (_, i) => i + 1) : [size + 1]
      }
    })
    assert.deepEqual(calls, [1, 2])
    assert.equal(options.at(-1), size + 1)
  })
}

test('a failed or truncated candidate list never resolves as a valid selection source', async () => {
  await assert.rejects(
    loadOptionPages(async (page) => {
      if (page === 2) throw new Error('offline')
      return { list: [1], total: 2 }
    }),
    /offline/
  )
  await assert.rejects(loadOptionPages(async () => ({ list: [], total: 1 })))
  assert.deepEqual(await loadOptionPages(async () => ({ list: [], total: 0 })), [])
})
