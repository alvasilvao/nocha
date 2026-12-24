// A recording is kept while it's written out, and sent if the app was closed meanwhile (lib/voice-queue.ts).
import { beforeEach, expect, it, vi } from 'vitest'

const store = vi.hoisted(() => ({ all: new Map<number, Record<string, unknown>>(), next: 1 }))
vi.mock('#/lib/idb', () => ({
  idbStore: () => async (_m: string, f: (s: unknown) => unknown) =>
    f({
      getAll: () => [...store.all.values()].map((o) => ({ ...o })),
      delete: (id: number) => void store.all.delete(id),
      put: (o: { id: number }) => void store.all.set(o.id, o),
      add: (o: object) => (store.all.set(store.next, { ...o, id: store.next }), store.next++),
    }),
}))
const { adoptLeft, allPending, holdRecording } = await import('#/lib/voice-queue')
const wav = new Blob(['x'])
beforeEach(() => store.all.clear())

it('is held, then dropped once its words are saved', async () => {
  const h = holdRecording({ wav, to: 'today', at: 1, typed: 'typed' })
  await new Promise((r) => setTimeout(r, 5))
  await adoptLeft(await allPending(), Date.now())
  expect(await allPending()).toMatchObject([{ held: h.key, key: h.key }])
  await h.drop()
  expect(await allPending()).toEqual([])
})

it('waits like the rest when it could not be written out, with the same key', async () => {
  const h = holdRecording({ wav, to: 'task', at: 1, typed: 'typed' })
  expect(await h.release()).toBe(true)
  const [p] = await allPending()
  expect(p).toMatchObject({ key: h.key, to: 'task' })
  expect([p.held, p.typed]).toEqual([undefined, undefined])
})

it('left by a page that went away: sent, with the words typed with it on their own', async () => {
  store.all.set(9, { id: 9, wav, to: 'append', noteId: 'N', title: 'N', at: 1, key: 'k', held: 'k', typed: 'typed' })
  await adoptLeft(await allPending(), 60_000)
  expect((await allPending())[0].held).toBe('k') // not long enough, where there are no locks to ask
  await adoptLeft(await allPending(), 3_600_000)
  const all = await allPending()
  expect(all.find((p) => p.wav)).toEqual({ id: 9, wav, to: 'append', noteId: 'N', title: 'N', at: 1, key: 'k' })
  expect(all.find((p) => !p.wav)).toMatchObject({ text: 'typed', to: 'append', noteId: 'N' })
  expect(all).toHaveLength(2)
})
