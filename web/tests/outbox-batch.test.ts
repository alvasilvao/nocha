// Changes made offline go out together, and the page is brought up to date once (lib/outbox.ts).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const store = vi.hoisted(() => ({ ops: new Map<number, Record<string, unknown>>(), next: 1 }))
vi.mock('#/lib/idb', () => ({
  idbStore: () => async (_mode: string, f: (s: unknown) => unknown) =>
    f({
      getAll: () => [...store.ops.values()].map((o) => ({ ...o })),
      delete: (id: number) => void store.ops.delete(id),
      put: (o: { id: number }) => void store.ops.set(o.id, o),
      add: (o: object) => (store.ops.set(store.next, { ...o, id: store.next }), store.next++),
    }),
}))
const net = vi.hoisted(() => ({ down: false, signedOut: false, sent: [] as string[] }))
vi.mock('#/functions/todos', () => ({
  addTodoText: async ({ data }: { data: { text: string } }) => {
    if (net.down) throw new TypeError('Failed to fetch')
    if (net.signedOut) throw new Error('NOCHA_SIGNED_OUT')
    if (data.text === 'refused') throw new Error('No')
    net.sent.push(data.text)
    return { noteId: 'n', raw: data.text }
  },
  setTodoDone: async () => {
    throw new Error('disk full')
  },
}))
for (const m of ['channels', 'messages', 'notes', 'push', 'saved', 'threads']) vi.doMock(`#/functions/${m}`, () => new Proxy({}, { get: (_t, k) => (k === 'then' ? undefined : vi.fn()), has: () => true }))

beforeEach(() => {
  vi.stubGlobal('indexedDB', {})
  store.ops.clear()
  net.sent = []
})
afterEach(() => vi.unstubAllGlobals())

it('sends all that waits, then refreshes once; what was sent never goes twice', async () => {
  const { enqueue, flush, setOutboxRefresh } = await import('#/lib/outbox')
  net.down = true
  for (const t of ['one', 'two', 'refused', 'three']) expect(await enqueue({ kind: 'todo-add', text: t })).toBe('queued')
  net.down = false
  const refresh = vi.fn(async () => {
    // Sent, and out of the store already: a page closed here doesn't send them again.
    expect(net.sent).toEqual(['one', 'two', 'three'])
    expect([...store.ops.values()].map((o) => o.text)).toEqual(['refused'])
  })
  setOutboxRefresh(refresh)
  await flush(true)
  expect(refresh).toHaveBeenCalledTimes(1)
  await flush(true)
  expect(net.sent).toEqual(['one', 'two', 'three'])
  expect(await enqueue({ kind: 'todo-add', text: 'four' })).toBe('sent')
  expect(refresh).toHaveBeenCalledTimes(2)
}, 10_000)

it('Home counts what was just marked, until it’s undone', async () => {
  const { answersNow, newNotesNow, remindersNow, threadUnreadNow, unreadNow } = await import('#/lib/outbox')
  const seen = (left: number, undoKey: string) => ({ at: 1, kind: 'notes-seen' as const, left, undoKey })
  expect(newNotesNow(3, [seen(2, 'a'), seen(1, 'b')])).toBe(1)
  expect(newNotesNow(1, [seen(2, 'a'), seen(1, 'b')])).toBe(1) // loaded again since: not counted twice
  expect(newNotesNow(3, [seen(2, 'a'), { at: 2, kind: 'reads-undo', undoKey: 'a' }])).toBe(3)
  expect(newNotesNow(3, [{ at: 1, kind: 'all-read', notes: false }])).toBe(3)
  expect(threadUnreadNow(7, 2, [{ at: 1, kind: 'all-read', notes: false }])).toBe(2) // Catch up's: posts only
  expect(threadUnreadNow(7, 2, [{ at: 1, kind: 'all-read', notes: false, home: true }])).toBe(0) // Home's
  expect(threadUnreadNow(7, 2, [{ at: 1, kind: 'all-read' }])).toBe(0)
  expect(remindersNow(2, [{ at: 1, kind: 'all-read', notes: false }])).toBe(2)
  expect(remindersNow(2, [{ at: 1, kind: 'all-read', notes: false, home: true }])).toBe(0)
  expect(remindersNow(2, [{ at: 1, kind: 'notifications-read', ids: 'all', read: true }])).toBe(0)
  expect(answersNow('dm-tutor', 1, [{ at: 1, kind: 'channel-read', channelId: 'dm-tutor', read: true }])).toBe(0)
  expect(answersNow('dm-tutor', 1, [{ at: 1, kind: 'channel-read', channelId: 'dm-scout', read: true }])).toBe(1)
  const read = { at: 1, kind: 'read-cursor' as const, channelId: 'c', lastReadId: 9, left: 10 }
  expect(unreadNow('c', 60, [read])).toBe(10)
  expect(unreadNow('other', 60, [read])).toBe(60)
})

it('signed out: what waits stays, and goes once signed in', async () => {
  const { enqueue, flush } = await import('#/lib/outbox')
  net.signedOut = true
  expect(await enqueue({ kind: 'todo-add', text: 'kept' })).toBe('queued')
  expect([...store.ops.values()]).toMatchObject([{ text: 'kept' }])
  expect([...store.ops.values()][0].failed).toBeUndefined()
  net.signedOut = false
  await flush(true)
  expect(net.sent).toEqual(['kept'])
})

it('an error in Nocha keeps a tick, to try again', async () => {
  const { enqueue } = await import('#/lib/outbox')
  await enqueue({ kind: 'todo-done', noteId: 'n', line: 0, raw: '- [ ] a', done: true })
  expect([...store.ops.values()]).toMatchObject([{ kind: 'todo-done', failed: 'disk full' }])
})
