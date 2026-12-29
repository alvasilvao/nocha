// @vitest-environment happy-dom
// The cards in a note (pictures, files, quotes) are kept for offline (lib/note-cards.ts).
import { server } from './ui'
import { beforeEach, expect, it, vi } from 'vitest'

const kept = new Map<string, { id: string }>()
vi.doMock('#/lib/idb', () => ({
  idbStore: () => async (_mode: string, fn: (s: unknown) => unknown) =>
    fn({ put: (k: { id: string }) => kept.set(k.id, k), delete: (id: string) => kept.delete(id), count: () => kept.size, getAll: () => [...kept.values()] }),
}))
const { loadCards } = await import('#/lib/note-cards')
beforeEach(() => kept.clear())
const load = async (targets: string[]) => {
  const show = vi.fn()
  await loadCards(targets, show)
  return show.mock.calls
}

it('shows the kept cards when Nocha can’t be reached, only the ones asked for', async () => {
  server.getEmbeds.mockResolvedValue({ 'a.png': 'A', 'b.pdf': 'B' })
  expect(await load(['a.png', 'b.pdf'])).toEqual([[{ 'a.png': 'A', 'b.pdf': 'B' }, false]])
  await vi.waitFor(() => expect(kept.size).toBe(2))
  server.getEmbeds.mockRejectedValue(new TypeError('Failed to fetch'))
  expect(await load(['a.png', 'new.png'])).toEqual([[{ 'a.png': 'A' }, true]])
})

it('shows them while Nocha is slow, then its answer', async () => {
  vi.useFakeTimers()
  try {
    kept.set('a.png', { id: 'a.png', html: 'old', at: 1 } as never)
    let answer!: (v: unknown) => void
    server.getEmbeds.mockReturnValue(new Promise((r) => (answer = r)))
    const show = vi.fn()
    const done = loadCards(['a.png'], show)
    await vi.advanceTimersByTimeAsync(1100)
    answer({ 'a.png': 'new' })
    await done
    expect(show.mock.calls).toEqual([[{ 'a.png': 'old' }, true], [{ 'a.png': 'new' }, false]])
  } finally {
    vi.useRealTimers()
  }
})

it('asks for more than one request draws in several, and shows them all together', async () => {
  const targets = Array.from({ length: 230 }, (_, i) => `${i}.png`)
  server.getEmbeds.mockClear()
  // As the server does: only the first 100 of each.
  server.getEmbeds.mockImplementation(async ({ data }: { data: string[] }) => Object.fromEntries(data.slice(0, 100).map((t) => [t, t])))
  const calls = await load(targets)
  expect(server.getEmbeds).toHaveBeenCalledTimes(3)
  expect(calls).toHaveLength(1)
  expect(Object.keys(calls[0][0])).toHaveLength(230)
})
