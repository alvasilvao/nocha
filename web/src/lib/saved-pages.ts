// Channels, DMs, threads and notes opened before show at once from the copy this device saved, also after the app
// starts again (a deploy, say) and offline; Nocha is asked at the same time, and its answer takes the copy's place
// if it differs. (Within one start of the app the router keeps pages in memory and does the same itself.)
//
// Only for opening a page. One already on screen that loads again (a live update, after a change of mine)
// always waits for Nocha. And a copy that may be behind isn't shown at once (`trust`): Nocha gets WAIT_MS first.
// Text being typed is safe: the note editor merges what comes later (components/NoteSession.tsx).
//
// Each copy is what the route's loader returned, in IndexedDB. The service worker's copies (public/sw.js) are
// raw answers by URL, for everything else and for the app's start. Signing out drops both
// (server/auth-pages.server.ts). Browser only.
import type { AnyRouter } from '@tanstack/react-router'
import { bootTiming } from '#/lib/data-timing'
import { isUnavailable } from '#/lib/errors'
import { idbStore } from '#/lib/idb'
import { noteSlug } from '#/lib/note-links'
import { draftKey } from '#/lib/note-sessions'
import { deviceOffline } from '#/lib/offline'
import { changedAt, copyAnsweredAt } from '#/lib/server-fetch'
import { whenQuiet } from '#/lib/when-quiet'

/** The shape of what's saved. One more whenever it changes (tests/saved-pages-shape.test.ts says when): older copies are then left. */
export const FORMAT = 10
/** How long Nocha has to answer before a copy that may be behind is shown. */
export const WAIT_MS = 1000
/** After a change of mine, copies from before it may be behind for this long. */
export const CHANGE_MS = 2 * 60_000
/** An answer older than this isn't taken: Nocha is asked again. */
const TAKE_MS = 2000
const MAX_SAVED = 300

const CHANNEL = '/channels/$channel/{-$thread}'
const DM = '/dms/$agent/{-$thread}'
const NOTE = '/notes/$'
const ROUTES = [CHANNEL, DM, NOTE]

export type Saved = { id: string; format: number; at: number; data: unknown }
export type SavedStore = {
  get: (id: string) => Promise<Saved | undefined>
  put: (s: Saved) => Promise<unknown>
  drop: (id: string) => Promise<unknown>
  /** Keeps the newest `max`. */
  trim: (max: number) => Promise<unknown>
}

function browserStore(): SavedStore {
  const pages = idbStore('nocha-saved-pages', 'pages')
  // Each copy's time, apart: trimming needn't read them all.
  const times = idbStore('nocha-saved-times', 'times')
  const drop = async (id: string) => {
    await pages('readwrite', (s) => s.delete(id))
    await times('readwrite', (s) => s.delete(id))
  }
  return {
    get: (id) => pages('readonly', (s) => s.get(id) as IDBRequest<Saved | undefined>),
    put: async (saved) => {
      await times('readwrite', (s) => s.put({ id: saved.id, at: saved.at }))
      await pages('readwrite', (s) => s.put(saved))
    },
    drop,
    trim: async (max) => {
      const all = await times('readonly', (s) => s.getAll() as IDBRequest<{ id: string; at: number }[]>)
      for (const { id } of all.sort((a, b) => b.at - a.at).slice(max)) await drop(id)
    },
  }
}

type Match = { routeId: string; params: unknown; loaderDeps: unknown; loaderData?: unknown; status: string }
type Ctx = { params: Record<string, string | undefined>; deps: { at?: number }; location: { hash: string } }

const keyOf = (id: string, params: unknown, deps: unknown) => JSON.stringify([id, params, deps ?? null])
const keyOfMatch = (m: Match) => keyOf(m.routeId, m.params, m.loaderDeps)

type ChannelData = {
  channel: { id: string }
  messages: { id: number; createdAt: number; noteId: string | null }[]
  pinned: { id: number; createdAt: number; noteId: string | null }[]
  thread: { answering?: unknown } | null
}
type RootData = { channels: { id: string; unread: number; lastAt: number | null }[]; threads: { unread: number } }

/**
 * Whether a copy can be shown at once ('now'), after giving Nocha a moment ('wait'), or not at all ('never': it has a
 * note with a draft, which is brought back over the note as it is, not as it was).
 */
export function trust(saved: Saved, routeId: string, ctx: Ctx, root: RootData | undefined): 'now' | 'wait' | 'never' {
  const draft = (id: string | null | undefined) => !!id && localStorage.getItem(draftKey(id)) !== null
  const mine = changedAt()
  const behind = saved.at <= mine && Date.now() - mine < CHANGE_MS
  if (routeId === NOTE) {
    const { id } = saved.data as { id: string }
    if (draft(id)) return 'never'
    // Renamed since it was saved under this address.
    return behind || noteSlug(id) !== noteSlug(ctx.params._splat ?? '') ? 'wait' : 'now'
  }
  const { channel, messages, pinned, thread } = saved.data as ChannelData
  const posts = [...messages, ...pinned]
  if (posts.some((m) => draft(m.noteId))) return 'never'
  if (behind) return 'wait'
  // A channel opens at its first new post, once: with the copy of before, it would open at the wrong place.
  const now = root?.channels.find((c) => c.id === channel.id)
  if (!now || now.unread > 0) return 'wait'
  if (now.lastAt !== null && !posts.some((m) => m.createdAt >= now.lastAt!)) return 'wait'
  const linked = Number(/^m(\d+)/.exec(ctx.location.hash.replace(/^#/, ''))?.[1]) || undefined
  if (ctx.params.thread) return thread && !thread.answering && !root!.threads.unread && !linked ? 'now' : 'wait'
  const target = ctx.deps?.at ?? linked
  return target && !posts.some((m) => m.id === target) ? 'wait' : 'now'
}

/** The same but for when a note was read (`at`, lib/note-version.ts), which is new each time. */
function same(a: unknown, b: unknown) {
  const text = (v: unknown) =>
    JSON.stringify(v, function (this: Record<string, unknown>, k, x) {
      return k === 'noteAt' || (k === 'at' && 'hash' in this) ? undefined : x
    })
  return text(a) === text(b)
}

let shownAt = -1
/** When a copy was last given to a page (performance.now()), for its timings (lib/perf.ts). */
export const savedShownAt = () => shownAt

type Answer = { at: number; run: () => unknown }

export function savedFirst(router: AnyRouter, store: SavedStore = browserStore()) {
  // Copies given to the router, and Nocha's answer to each once it's here and differs.
  const answers = new WeakMap<object, Answer>()
  // The answer a page is being loaded again for.
  const taking = new Map<string, Answer>()
  const savedNow = new Set<string>()

  const shown = () => (router.state.matches as Match[]).filter((m) => ROUTES.includes(m.routeId) && m.status === 'success' && m.loaderData)
  const read = (key: string) =>
    store.get(key).then(
      (s) => (s?.format === FORMAT ? s : null),
      () => null,
    )
  const save = (key: string, data: unknown, at: number) => {
    savedNow.add(key)
    void (data ? store.put({ id: key, format: FORMAT, at, data }) : store.drop(key)).catch(() => {})
  }

  /** The page on screen is a copy and Nocha's answer is here: that, in its place. */
  const settle = () => {
    for (const m of shown()) {
      const answer = answers.get(m.loaderData as object)
      if (!answer) continue
      answers.delete(m.loaderData as object)
      const key = keyOfMatch(m)
      if (Date.now() - answer.at < TAKE_MS) taking.set(key, answer)
      void Promise.resolve(router.invalidate({ filter: (x: Match) => keyOfMatch(x) === key })).finally(() => taking.delete(key))
    }
  }

  // Loading a page again for its answer loads the layout around it too, which would hold the answer up for another
  // round trip: that keeps what it has, unless it was being loaded anyway.
  for (const [id, route] of Object.entries(router.routesById as Record<string, AnyRouter['routeTree']>)) {
    const loader = route.options.loader
    if (ROUTES.includes(id) || typeof loader !== 'function') continue
    let loading = 0
    route.options.loader = async (ctx: Ctx) => {
      const has = (router.state.matches as Match[]).find((m) => m.routeId === id && keyOfMatch(m) === keyOf(id, ctx.params, ctx.deps))
      if (taking.size && !loading && has?.status === 'success' && has.loaderData !== undefined) return has.loaderData
      loading++
      try {
        return await loader(ctx)
      } finally {
        loading--
      }
    }
  }

  for (const id of ROUTES) {
    const route = (router.routesById as Record<string, AnyRouter['routeTree']>)[id]
    const loader = route?.options.loader
    if (typeof loader !== 'function') continue
    route.options.loader = async (ctx: Ctx) => {
      const key = keyOf(id, ctx.params, ctx.deps)
      const taken = taking.get(key)
      if (taken) return taken.run()

      const began = Date.now()
      // The service worker's copy in place of Nocha's answer is no newer than the one here.
      const isCopy = () => copyAnsweredAt() >= began
      let answered = false
      const asked = (async () => {
        const data: unknown = await loader(ctx)
        answered = true
        if (!isCopy()) save(key, data, began)
        return data
      })()
      if (shown().some((m) => keyOfMatch(m) === key)) return asked

      const away = asked.then(
        () => false,
        (e: unknown) => isUnavailable(e),
      )
      const saved = await Promise.race([read(key), away.then((yes) => (yes ? read(key) : null))])
      if (!saved || answered) return asked
      const how = trust(saved, id, ctx, router.state.matches[0]?.loaderData as RootData | undefined)
      if (how === 'never') return asked
      if (how === 'wait') {
        const wait = new Promise<true>((r) => setTimeout(r, deviceOffline() ? 0 : WAIT_MS, true))
        if (!(await Promise.race([away, wait]))) return asked
      }

      const copy = saved.data as object
      shownAt = performance.now()
      const arrived = (run: Answer['run']) => {
        answers.set(copy, { at: Date.now(), run })
        settle()
      }
      void asked.then(
        (data) => !isCopy() && !same(copy, data) && arrived(() => data),
        // Gone, moved, or a bug: shown as it would have been. No answer: the copy stays (lib/offline.ts says when Nocha's back).
        (e: unknown) => {
          if (!isUnavailable(e)) arrived(() => Promise.reject(e))
        },
      )
      return copy
    }
  }

  // An answer can come before its page is on screen (loaded on touch, or still sliding in).
  router.subscribe('onResolved', settle)

  return {
    /** The page the app started with came whole from the server, not through a loader. */
    saveStart: () => {
      if (!bootTiming().copy)
        for (const m of shown()) if (!savedNow.has(keyOfMatch(m)) && !answers.has(m.loaderData as object)) save(keyOfMatch(m), m.loaderData, performance.timeOrigin)
      void store.trim(MAX_SAVED).catch(() => {})
    },
  }
}

/** For the app's router (router.tsx). */
export function startSavedPages(router: AnyRouter) {
  if (typeof indexedDB === 'undefined') return
  const { saveStart } = savedFirst(router)
  whenQuiet(saveStart)
}
