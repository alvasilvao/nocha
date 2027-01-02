// Changes made while Nocha can't be reached, kept in the browser (IndexedDB) and sent, oldest
// first, once it can: to-dos added and ticked on /todo, quotes, marking things read (channels, Catch
// up, Read later, notifications, threads) and saving links to Read later (from a post, or typed there). Voice captures and typed
// captures have their own queue (lib/voice-queue.ts); a note being edited keeps its draft
// (components/NoteSession.tsx). Browser only.
//
// Everything goes through here, online too: queued, then sent at once. A change stays queued only
// if sending fails; the page shows it from the queue meanwhile (useOutbox), so it never looks lost.
import { spaceKey } from '#/lib/space'
import { useEffect, useState } from 'react'
import { markAllRead, markChannel, setPostRead, setReadCursor, undoMarkedRead } from '#/functions/channels'
import { clearReminders } from '#/functions/messages'
import { removeSavedLink, saveSharedLink, setReadLater, setSavedDone } from '#/functions/saved'
import { markNotesSeen, markQuoted, saveQuote } from '#/functions/notes'
import { markNotificationsRead } from '#/functions/push'
import { markAllThreadsRead, markThread } from '#/functions/threads'
import { addTodoText, setTodoDone } from '#/functions/todos'
import { changeKey } from '#/lib/change-key'
import { errorText, isSignedOut, isUnavailable } from '#/lib/errors'
import { idbStore } from '#/lib/idb'
import { aside } from '#/lib/server-fetch'
import { onReachable } from '#/lib/offline'
import { quoteMarkdown } from '#/lib/quote'
import type { QuoteSource } from '#/lib/quote'

// failed: Nocha failed at it (an error that isn't Nocha being out of reach). It stays queued (KEPT), shown
// with the error (Retry or drop it: routes/todo.tsx, components/KeptChanges.tsx), and is no longer sent by itself; the rest go on.
// key: its own, so that sent twice (the answer never came) it's done once (server/once.server.ts).
export type Op = { id?: number; at: number; key?: string; failed?: string } & (
  | { kind: 'todo-add'; text: string }
  // undo: this one undoes a tick (no Undo offered for it in turn).
  | { kind: 'todo-done'; noteId: string; line: number; raw: string; done: boolean; undo?: boolean }
  // A quote saved to a note (noteId; none: today's), with a link to its line when it's from a note
  // (src.note): marked when it's sent. title: the note's, for the toasts.
  | { kind: 'quote'; text: string; src: QuoteSource; line?: number; noteId?: string; title?: string }
  // A channel's posts all read (read: true) or its latest unread again; or read up to a post.
  | { kind: 'channel-read'; channelId: string; read: boolean }
  // back: Mark unread from here (otherwise the cursor only moves forward).
  // reminders: the due reminders shown, by post id, are done (true: all the channel's, an older page's).
  // left: how many unread it leaves (Catch up shows the first 50), for the badge until it's sent.
  | { kind: 'read-cursor'; channelId: string; lastReadId: number; reminders?: number[] | boolean; back?: boolean; left?: number; undoKey?: string }
  // One post read, or unread again. left: how many unread its channel has then.
  | { kind: 'post-read'; postId: number; channelId: string; read: boolean; left: number }
  // notes: each with the version shown (its hash). ids: an older page's, queued before that.
  // left: how many cards New in notes has after it, for Home's count until it's sent.
  | { kind: 'notes-seen'; notes?: { id: string; hash: string }[]; ids?: string[]; left?: number; undoKey?: string }
  // notes: false: Catch up's Mark all read, posts only; with home: true, Home's: threads and reminders too, not New in notes.
  | { kind: 'all-read'; notes?: boolean; home?: boolean; undoKey?: string }
  // Undo of one of the three above, by the undoKey it was made with.
  | { kind: 'reads-undo'; undoKey: string }
  | { kind: 'threads-read' }
  // One thread read, or unread again: its latest answer, or from a reply on (from).
  | { kind: 'thread-read'; postId: number; read: boolean; from?: number }
  | { kind: 'notifications-read'; ids: number[] | 'all'; read: boolean }
  // Read later: a link read (done) or back; a link from a message saved (on) or taken off.
  | { kind: 'later-done'; savedId: number; done: boolean }
  | { kind: 'later-save'; messageId: number; url: string; on: boolean }
  // A link typed on the Read later page.
  | { kind: 'later-add'; url: string }
  // A link taken off, from anywhere but the post it's in.
  | { kind: 'later-remove'; url: string }
)
type OpInput = Op extends infer T ? (T extends Op ? Omit<T, 'id' | 'at' | 'key' | 'failed'> : never) : never

/** What sending one returned: the to-do as written (todo-add: where it went, for Undo). */
export type Sent = { op: Op; result: { noteId?: string; raw: string } }

/** What waits, less the marks undone while they waited. */
const notUndone = (queued: Op[]) => {
  const undone = new Set(queued.flatMap((o) => (o.kind === 'reads-undo' && !o.failed ? [o.undoKey] : [])))
  return undone.size ? queued.filter((o) => !('undoKey' in o && o.undoKey && undone.has(o.undoKey))) : queued
}

/**
 * A channel's unread count as it'll be once what waits is sent: marked read (alone, or with
 * everything) is 0, marked unread is at least 1.
 */
export function unreadNow(channelId: string, unread: number, queued: Op[]) {
  let n = unread
  for (const o of notUndone(queued)) {
    if (o.failed) continue
    if (o.kind === 'all-read') n = 0
    else if (o.kind === 'channel-read' && o.channelId === channelId) n = o.read ? 0 : Math.max(n, 1)
    else if (o.kind === 'read-cursor' && o.channelId === channelId && o.left !== undefined) n = Math.min(n, o.left)
    else if (o.kind === 'post-read' && o.channelId === channelId) n = o.read ? Math.min(n, o.left) : Math.max(n, o.left)
  }
  return n
}

/** Whether a post is unread once what waits is sent, as unreadNow for its channel. */
export function postUnreadNow(post: { id: number; unread: boolean; channel: { id: string } }, queued: Op[]) {
  let unread = post.unread
  for (const o of notUndone(queued)) {
    if (o.failed) continue
    if (o.kind === 'all-read') unread = false
    else if (o.kind === 'post-read' && o.postId === post.id) unread = !o.read
    else if (o.kind === 'channel-read' && o.channelId === post.channel.id && o.read) unread = false
    else if (o.kind === 'read-cursor' && o.channelId === post.channel.id) {
      if (post.id <= o.lastReadId) unread = o.back ? unread : false
      else if (o.back) unread = true
    }
  }
  return unread
}

/** How many cards New in notes will have once what waits is sent, as unreadNow for a channel. */
export function newNotesNow(count: number, queued: Op[]) {
  let n = count
  for (const o of notUndone(queued)) {
    if (o.failed) continue
    if (o.kind === 'all-read' && o.notes !== false) n = 0
    else if (o.kind === 'notes-seen' && o.left !== undefined) n = Math.min(n, o.left)
  }
  return n
}

/** Whether a note in New in notes' list is unseen once what waits is sent, as postUnreadNow. */
export function noteUnseenNow(note: { id: string; hash: string; unseen: boolean }, queued: Op[]) {
  if (!note.unseen) return false
  return !notUndone(queued).some(
    (o) => !o.failed && ((o.kind === 'all-read' && o.notes !== false) || (o.kind === 'notes-seen' && !!o.notes?.some((n) => n.id === note.id && n.hash === note.hash))),
  )
}

/** A thread's unread answers as they'll be once what waits is sent, as unreadNow for a channel. */
export function threadUnreadNow(postId: number, unread: number, queued: Op[]) {
  let n = unread
  for (const o of notUndone(queued)) {
    if (o.failed) continue
    if ((o.kind === 'all-read' && (o.notes !== false || o.home)) || o.kind === 'threads-read') n = 0
    else if (o.kind === 'thread-read' && o.postId === postId) n = o.read ? 0 : Math.max(n, 1)
  }
  return n
}

/** A DM's unread answers, as threadUnreadNow for one thread: the DM marked read is its threads read. */
export function answersNow(channelId: string, answers: number, queued: Op[]) {
  let n = answers
  for (const o of notUndone(queued)) {
    if (o.failed) continue
    if ((o.kind === 'all-read' && (o.notes !== false || o.home)) || o.kind === 'threads-read') n = 0
    else if (o.kind === 'channel-read' && o.channelId === channelId && o.read) n = 0
  }
  return n
}

/** Unread reminders, as unreadNow for a channel. */
export function remindersNow(unread: number, queued: Op[]) {
  let n = unread
  for (const o of notUndone(queued)) {
    if (o.failed) continue
    if ((o.kind === 'all-read' && (o.notes !== false || o.home)) || (o.kind === 'notifications-read' && o.ids === 'all' && o.read)) n = 0
  }
  return n
}

const run = idbStore('nocha-outbox', 'ops')

const all = async () => ((await run('readonly', (s) => s.getAll())) as Op[]).sort((a, b) => a.at - b.at)
const remove = (id: number) => run('readwrite', (s) => s.delete(id))
const put = (op: Op) => run('readwrite', (s) => s.put(op))

/**
 * Whether sending may work later: Nocha out of reach (offline, restarting), this device signed out, or this page being from
 * an older build than Nocha's (its server functions are gone; the page reloads: __root.tsx).
 */
const mayPass = (e: unknown) => isUnavailable(e) || isSignedOut(e) || (e instanceof Error && /server function info not found|^Space changed/i.test(e.message))

/** Something of mine, kept (failed, to try again) when Nocha fails at it. What's read or not isn't: marked again by then, or not worth it. */
const KEPT: Op['kind'][] = ['todo-add', 'todo-done', 'quote', 'later-add', 'later-save', 'later-remove', 'later-done']

// Who's watching: pages showing the queue, and those waiting for what was sent.
let ops: Op[] = []
// Sent, but the page isn't up to date with them yet: shown as if they still waited.
let landed: Op[] = []
const watchers = new Set<(ops: Op[]) => void>()
const sentWatchers = new Set<(s: Sent) => void>()
const failWatchers = new Set<(op: Op, error: string) => void>()
let refresh: () => Promise<unknown> = async () => {}
// Other tabs change the queue too.
const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(spaceKey('nocha-outbox'))
channel?.addEventListener('message', () => void reload())

async function reload() {
  ops = await all().then((l) => [...landed, ...l], () => ops)
  for (const w of watchers) w(ops)
}
const changed = async () => {
  await reload()
  channel?.postMessage('changed')
}

/** The root layout says how to bring the page up to date after something is sent. */
export function setOutboxRefresh(fn: () => Promise<unknown>) {
  refresh = fn
}

let writing: Promise<unknown> = Promise.resolve()
/** Once the change just queued shows in useOutbox: a page opened then has it from the start. Never long. */
export const queuedShown = () => Promise.race([writing, new Promise((r) => setTimeout(r, 200))])

/**
 * Queues a change and tries to send it: 'sent' if Nocha took it now (or refused it: onFailed
 * says so), 'queued' if it waits for the connection. Without IndexedDB (private mode) it's sent
 * directly, and throws if that fails.
 */
export async function enqueue(input: OpInput): Promise<'sent' | 'queued'> {
  const op = { ...input, at: Date.now(), key: changeKey() } as Op
  const added = run('readwrite', (s) => s.add(op)) as Promise<number>
  const shown = added.then(changed)
  writing = shown.catch(() => {})
  let id: number
  try {
    id = await added
  } catch {
    const result = await send(op)
    if (result.ok) {
      await refresh()
      for (const w of sentWatchers) w({ op, result: result.value })
    } else for (const w of failWatchers) w(op, result.error)
    return 'sent'
  }
  await shown
  await flush(true)
  // Refused (failed) counts as sent: onFailed has said so.
  return ops.some((o) => o.id === id && !o.failed) ? 'queued' : 'sent'
}

/** Drops a queued change without sending it. */
export async function discard(id: number) {
  await remove(id).catch(() => {})
  await changed()
}

type Result = { ok: true; value: { noteId?: string; raw: string } } | { ok: false; error: string }

const done: Result = { ok: true, value: { raw: '' } }

/** Sends one. Throws when it may work later (offline, Nocha down); { ok: false } when it never will. */
async function send(op: Op): Promise<Result> {
  switch (op.kind) {
    case 'todo-add':
      return { ok: true, value: await addTodoText({ data: { text: op.text, key: op.key } }) }
    case 'todo-done': {
      const r = await setTodoDone({ data: { noteId: op.noteId, line: op.line, raw: op.raw, done: op.done, at: op.at, key: op.key } })
      return r.ok ? { ok: true, value: { noteId: op.noteId, raw: r.raw } } : { ok: false, error: r.error }
    }
    case 'quote': {
      // Its line marked first, for the link back (left out if it can't be found: the quote still goes).
      let src = op.src
      if (src.note) {
        const r = await markQuoted({ data: { id: src.note, text: op.text, line: op.line } }).catch((e: unknown) => {
          if (isUnavailable(e)) throw e
          return { ref: null }
        })
        if (r.ref) src = { ...src, ref: r.ref }
      }
      const r = await saveQuote({ data: { text: quoteMarkdown(op.text, src), id: op.noteId, key: op.key } })
      return r.ok ? { ok: true, value: { noteId: r.id, raw: '' } } : { ok: false, error: r.error }
    }
    case 'channel-read':
      await markChannel({ data: { channelId: op.channelId, read: op.read, at: op.at } })
      return done
    case 'read-cursor':
      await setReadCursor({ data: { channelId: op.channelId, lastReadId: op.lastReadId, back: op.back, undoKey: op.undoKey }, fetch: op.back ? undefined : aside })
      if (op.reminders)
        await clearReminders({ data: { channelId: op.channelId, at: op.at, ids: Array.isArray(op.reminders) ? op.reminders : undefined, undoKey: op.undoKey }, fetch: aside })
      return done
    case 'post-read':
      await setPostRead({ data: { postId: op.postId, read: op.read } })
      return done
    case 'notes-seen':
      await markNotesSeen({ data: { notes: op.notes ?? op.ids ?? [], undoKey: op.undoKey } })
      return done
    case 'all-read':
      await markAllRead({ data: { notes: op.notes, home: op.home, at: op.at, undoKey: op.undoKey } })
      return done
    case 'reads-undo':
      if (!(await undoMarkedRead({ data: { undoKey: op.undoKey, key: op.key } })).ok) return { ok: false, error: 'It can’t be undone any more' }
      return done
    case 'threads-read':
      await markAllThreadsRead({ data: { at: op.at } })
      return done
    case 'thread-read':
      await markThread({ data: { postId: op.postId, read: op.read, from: op.from, at: op.at } })
      return done
    case 'notifications-read':
      await markNotificationsRead({ data: { ids: op.ids, read: op.read, at: op.at } })
      return done
    case 'later-done':
      await setSavedDone({ data: { id: op.savedId, done: op.done } })
      return done
    case 'later-save':
      await setReadLater({ data: { messageId: op.messageId, url: op.url, on: op.on } })
      return done
    case 'later-add':
      await saveSharedLink({ data: { url: op.url, title: '' } })
      return done
    case 'later-remove':
      await removeSavedLink({ data: { url: op.url } })
      return done
  }
}

let localRun: Promise<void> | null = null
/**
 * One sender at a time, across tabs too (a Web Lock), so nothing is sent twice. wait: run after the
 * one sending now (to know whether a change just queued went out); otherwise leave it to that one.
 */
async function withLock(fn: () => Promise<void>, wait: boolean) {
  if (navigator.locks)
    return navigator.locks.request('nocha-outbox', { ifAvailable: !wait }, (lock) => (lock ? fn() : undefined))
  if (localRun) {
    if (!wait) return
    await localRun.catch(() => {})
    return withLock(fn, wait)
  }
  localRun = fn()
  try {
    await localRun
  } finally {
    localRun = null
  }
}

/** Sends one that failed again. */
export async function retry(id: number) {
  const op = (await all().catch(() => [])).find((o) => o.id === id)
  if (!op) return
  await put({ ...op, failed: undefined }).catch(() => {})
  await changed()
  await flush(true)
}

/**
 * Sends everything waiting, oldest first, then brings the page up to date, once; stops at the first that fails in a way that may pass
 * (offline). One Nocha fails at doesn't hold up the rest: what's mine in it is kept, marked failed (KEPT).
 */
export function flush(wait = false) {
  if (typeof indexedDB === 'undefined') return Promise.resolve()
  return withLock(async () => {
    let sent = 0
    const took: Sent[] = []
    for (;;) {
      const op = (await all().catch(() => [])).find((o) => !o.failed)
      if (!op) break
      let result: Result
      try {
        result = await send(op)
      } catch (e) {
        if (mayPass(e)) break // still offline: next time
        sent++
        const error = errorText(e)
        if (KEPT.includes(op.kind)) await put({ ...op, failed: error })
        else await remove(op.id!)
        await changed()
        for (const w of failWatchers) w(op, error)
        continue
      }
      sent++
      if (result.ok) {
        landed.push(op)
        took.push({ op, result: result.value })
      }
      await remove(op.id!)
      await changed()
      if (!result.ok) for (const w of failWatchers) w(op, result.error)
    }
    if (took.length) {
      // The page catches up before the queued copies go, so nothing flickers back.
      await refresh().catch(() => {})
      landed = []
      await changed()
      for (const s of took) for (const w of sentWatchers) w(s)
    }
    if (!sent) await reload()
  }, wait)
}

// Nocha answering again (the worker says so, or the connection's back): send what waits.
if (typeof window !== 'undefined') onReachable(() => void flush())

/** What's waiting to be sent, kept up to date. */
export function useOutbox(): Op[] {
  const [list, setList] = useState<Op[]>(ops)
  useEffect(() => {
    watchers.add(setList)
    void reload()
    return () => void watchers.delete(setList)
  }, [])
  return list
}

/** Calls back for each change Nocha took (onSent) or refused for good (onFailed). */
export function useOutboxEvents(onSent?: (s: Sent) => void, onFailed?: (op: Op, error: string) => void) {
  useEffect(() => {
    if (onSent) sentWatchers.add(onSent)
    if (onFailed) failWatchers.add(onFailed)
    return () => {
      if (onSent) sentWatchers.delete(onSent)
      if (onFailed) failWatchers.delete(onFailed)
    }
  }, [onSent, onFailed])
}
