// @vitest-environment happy-dom
// A channel or note opened before shows from this device's copy until Nocha answers (lib/saved-pages.ts).
import { createMemoryHistory, createRootRoute, createRoute, createRouter } from '@tanstack/react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { FORMAT, WAIT_MS, savedFirst, trust } from '#/lib/saved-pages'
import type { Saved, SavedStore } from '#/lib/saved-pages'
import { keepLoaded } from '#/lib/keep-loaded'
import { draftKey } from '#/lib/note-sessions'
import { aside, serverFetch } from '#/lib/server-fetch'

const NOTE = '/notes/$'
const CHANNEL = '/channels/$channel/{-$thread}'
const HOUR = 3_600_000
const note = (body: string) => ({ id: 'A', body, hash: body, at: Math.random() })
const copy = (data: unknown, over: Partial<Saved> = {}): Saved => ({ id: '', format: FORMAT, at: Date.now() - HOUR, data, ...over })

let days = 0
beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(Date.now() + ++days * 24 * HOUR) // past any change an earlier test made
  localStorage.clear()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** Nocha's answer, given when the test says. */
function later() {
  let give!: (v: unknown) => void
  let fail!: (e: unknown) => void
  const promise = new Promise((a, b) => ((give = a), (fail = b)))
  return { promise, give, fail }
}

async function app(saved?: Saved) {
  const kept = new Map<string, Saved>()
  const store: SavedStore = {
    get: async (id) => kept.get(id) ?? (saved && id.includes('"a"') ? saved : undefined),
    put: async (s) => void kept.set(s.id, s),
    drop: async (id) => void kept.delete(id),
    trim: async () => {},
  }
  const load = vi.fn((_slug?: string): Promise<unknown> => Promise.resolve(note('from nocha')))
  const layout = vi.fn(async () => 'layout')
  const root = createRootRoute({ loader: layout })
  const home = createRoute({ getParentRoute: () => root, path: '/' })
  const page = createRoute({ getParentRoute: () => root, path: '/notes/$', loader: ({ params }) => load(params._splat) })
  const router = createRouter({ routeTree: root.addChildren([home, page]), history: createMemoryHistory({ initialEntries: ['/'] }) })
  savedFirst(router, store)
  keepLoaded(router)
  await router.load()
  const shown = () => {
    const m = router.state.matches.at(-1)!
    return m.status === 'success' ? (m.loaderData as { body: string } | undefined)?.body : m.status
  }
  const open = (href: string) => {
    router.history.push(href)
    return router.load()
  }
  const tick = (ms = 20) => vi.advanceTimersByTimeAsync(ms)
  return { router, load, layout, shown, open, tick, kept }
}

it('shows the copy at once, then Nocha’s answer', async () => {
  const { router, load, layout, shown, open, tick, kept } = await app(copy(note('saved')))
  const answer = later()
  load.mockReturnValue(answer.promise)
  void open('/notes/a')
  await tick()
  expect(shown()).toBe('saved')
  const asked = layout.mock.calls.length
  answer.give(note('newer'))
  await tick()
  // The layout isn't asked for again with it, and is the next time anything changes.
  expect(layout).toHaveBeenCalledTimes(asked)
  expect(shown()).toBe('newer')
  // Asked once: the answer that came is the one shown. And it's the copy for next time.
  expect(load).toHaveBeenCalledTimes(1)
  expect([...kept.values()].map((s) => (s.data as { body: string }).body)).toEqual(['newer'])
  await router.invalidate()
  await tick()
  expect(layout).toHaveBeenCalledTimes(asked + 1)
})

it('leaves the page alone when nothing changed', async () => {
  const { router, shown, open, tick } = await app(copy(note('from nocha')))
  const again = vi.spyOn(router, 'invalidate')
  void open('/notes/a')
  await tick()
  expect(shown()).toBe('from nocha')
  expect(again).not.toHaveBeenCalled()
})

it('keeps the copy with no answer, and says so when there is none', async () => {
  const { load, shown, open, tick } = await app(copy(note('saved')))
  load.mockRejectedValue(new Error('NOCHA_UNAVAILABLE:offline'))
  void open('/notes/a')
  await tick()
  expect(shown()).toBe('saved')
  void open('/notes/b')
  await tick()
  expect(shown()).toBe('error')
})

it('still shows a failure that isn’t Nocha being away', async () => {
  const { load, shown, open, tick } = await app(copy(note('saved')))
  const answer = later()
  load.mockReturnValue(answer.promise)
  void open('/notes/a')
  await tick()
  answer.fail(new Error('a bug'))
  await tick()
  expect(shown()).toBe('error')
})

it('waits for Nocha when a page on screen loads again', async () => {
  const { router, load, shown, open, tick } = await app(copy(note('saved')))
  void open('/notes/a')
  await tick()
  expect(shown()).toBe('from nocha')
  const answer = later()
  load.mockReturnValue(answer.promise)
  let done = false
  void router.invalidate({ sync: true }).then(() => (done = true))
  await tick(5000)
  expect(done).toBe(false)
  answer.give(note('after my change'))
  await tick()
  expect(done).toBe(true)
  expect(shown()).toBe('after my change')
})

it('updates a page that was loaded from its copy by a touch, before it opened', async () => {
  const { router, load, shown, open, tick } = await app(copy(note('saved')))
  const answer = later()
  load.mockReturnValue(answer.promise)
  void router.preloadRoute({ to: '/notes/a' } as never)
  await tick()
  answer.give(note('newer'))
  await tick()
  void open('/notes/a')
  await tick()
  expect(shown()).toBe('newer')
})

it('gives Nocha a moment first right after a change of mine, not after a page’s own calls', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('')))
  await aside('/x', { method: 'POST' })
  expect(trust(copy(note('x')), NOTE, { params: { _splat: 'a' }, deps: {}, location: { hash: '' } }, undefined)).toBe('now')
  const { load, shown, open, tick } = await app(copy(note('saved')))
  await serverFetch('/x', { method: 'POST' })
  const answer = later()
  load.mockReturnValue(answer.promise)
  void open('/notes/a')
  await tick(WAIT_MS - 100)
  expect(shown()).toBeUndefined()
  await tick(200)
  expect(shown()).toBe('saved')
})

it('doesn’t take the service worker’s old copy for an answer', async () => {
  const { load, shown, open, tick, kept } = await app(copy(note('saved')))
  vi.stubGlobal('fetch', async () => new Response('', { headers: { 'server-timing': 'copy' } }))
  load.mockImplementation(async () => {
    await new Promise((r) => setTimeout(r, 6000))
    await serverFetch('/x')
    return note('older still')
  })
  void open('/notes/a')
  await tick(7000)
  expect(shown()).toBe('saved')
  expect(kept.size).toBe(0)
})

it('leaves copies in another format, and of a note with a draft', async () => {
  for (const setUp of [() => copy(note('saved'), { format: FORMAT + 1 }), () => (localStorage.setItem(draftKey('A'), '{}'), copy(note('saved')))]) {
    const { load, shown, open, tick } = await app(setUp())
    const answer = later()
    load.mockReturnValue(answer.promise)
    void open('/notes/a')
    await tick(5000)
    expect(shown()).toBeUndefined()
    localStorage.clear()
  }
})

it('shows a channel’s copy at once only if it would open at the same place', () => {
  const post = (id: number) => ({ id, createdAt: id * 10, noteId: null })
  const page = copy({ channel: { id: 'c' }, messages: [post(1), post(2)], pinned: [], thread: null })
  const root = (over = {}, threads = 0) => ({ channels: [{ id: 'c', unread: 0, lastAt: 20, ...over }], threads: { unread: threads } })
  const ctx = (over = {}) => ({ params: { channel: 'c' }, deps: {}, location: { hash: '' }, ...over })
  expect(trust(page, CHANNEL, ctx(), root())).toBe('now')
  expect(trust(page, CHANNEL, ctx(), root({ unread: 1 }))).toBe('wait') // something new
  expect(trust(page, CHANNEL, ctx(), root({ lastAt: 30 }))).toBe('wait') // read elsewhere, not in the copy
  expect(trust(page, CHANNEL, ctx(), undefined)).toBe('wait')
  expect(trust(page, CHANNEL, ctx({ deps: { at: 2 } }), root())).toBe('now')
  expect(trust(page, CHANNEL, ctx({ deps: { at: 9 } }), root())).toBe('wait') // the post isn't in it
  expect(trust(page, CHANNEL, ctx({ location: { hash: 'm9' } }), root())).toBe('wait')
  const thread = copy({ ...(page.data as object), thread: { answering: null } })
  const inThread = ctx({ params: { channel: 'c', thread: '2' } })
  expect(trust(thread, CHANNEL, inThread, root())).toBe('now')
  expect(trust(thread, CHANNEL, inThread, root({}, 1))).toBe('wait')
  expect(trust(page, CHANNEL, inThread, root())).toBe('wait')
})
