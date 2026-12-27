// The notifications Nocha sent that have nowhere else to live (to-do alerts, reminders, thread
// replies, tests), kept 30 days for the /notifications page: one swiped away or missed can still be
// found and opened. New posts aren't kept here: they stay unread in their channel. A thread reply
// is: its only other trace is the Threads row's count. Server only.
//
// Each is unread until it's read: tapped (on the page, or the push itself: /api/notifications),
// marked read from its menu or with Mark all read, or when what it was about is read: the post
// (its channel opened, its thread, the channel marked read), the thread read to its end, the Read
// later list, the to-do's note.
// A to-do alert whose to-do is done, moved or gone is read too: there's nothing left to do about it
// (unless I've marked it unread myself).
//
// A to-do alert keeps its to-do's note and words, so the page can say what became of it: still
// open, done, moved to another time, or gone (deleted, or its words changed).
import { notify } from './bus.server'
import { db, stmt } from './db.server'
import { allTodos } from './todos.server'
import { fieldsOf, type TodoLine } from './todos.server'
import { hm, ymd } from '#/lib/dates'
import { calendarHref } from '#/lib/calendar-link'
import { whenLabel } from '#/lib/todo-fields'

/** Kept this long. */
const KEEP_MS = 30 * 86_400_000
/** The page shows at most this many. */
const LIMIT = 300

export type NotificationKind = 'todo' | 'reminder' | 'reply' | 'test'
/** A to-do alert's to-do, as it was when it went out. */
export type TodoRef = { noteId: string; line: number; words: string; day: string; start: number }

/** Bus channel: the bell's dot and the page follow it. */
export const NOTIFICATIONS = 'notifications'

/**
 * What reading marks a notification read: `m:<post id>` (a reminder), `later:<saved id>`, `note:<note id>`
 * (a to-do alert), `thread:<post id>` (replies in its thread); none for a test.
 */
export const postTarget = (id: number) => `m:${id}`
export const threadTarget = (postId: number) => `thread:${postId}`
export const laterTarget = (id: number) => `later:${id}`
export const noteTarget = (id: string) => `note:${id}`

/**
 * Keeps a notification just sent (or that would have been: with no devices it's still kept), and
 * returns its id (for the push: a tap marks it read), or null if it couldn't. A thread has one for
 * its replies: a newer one takes its place, unread and on top again. Never throws.
 */
export function recordNotification(
  n: { kind: NotificationKind; title: string; body: string; url: string; ref?: TodoRef; target?: string },
  now = Date.now(),
): number | null {
  try {
    stmt('DELETE FROM notifications WHERE sent_at < ?').run(now - KEEP_MS)
    if (n.kind === 'reply' && n.target) {
      const kept = stmt(`SELECT id FROM notifications WHERE kind = 'reply' AND target = ?`).get(n.target) as { id: number } | undefined
      if (kept) {
        stmt('UPDATE notifications SET title = ?, body = ?, url = ?, sent_at = ?, read_at = NULL, kept_unread = 0 WHERE id = ?').run(
          n.title,
          n.body,
          n.url,
          now,
          kept.id,
        )
        notify(NOTIFICATIONS)
        return kept.id
      }
    }
    const id = stmt('INSERT INTO notifications (kind, title, body, url, ref, target, sent_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      n.kind,
      n.title,
      n.body,
      n.url,
      n.ref ? JSON.stringify(n.ref) : null,
      n.target ?? (n.ref ? noteTarget(n.ref.noteId) : null),
      now,
    ).lastInsertRowid
    notify(NOTIFICATIONS)
    return Number(id)
  } catch (e) {
    console.error('notifications:', e)
    return null
  }
}

/** Unread, within the 30 days: the bell's dot. */
export const unreadNotifications = (now = Date.now()) =>
  (stmt('SELECT COUNT(*) AS n FROM notifications WHERE read_at IS NULL AND sent_at >= ?').get(now - KEEP_MS) as { n: number }).n

/** These notifications (or all of them, sent up to `before` if given) read, or unread again (read: false). */
export function setNotificationsRead(ids: number[] | 'all', read = true, now = Date.now(), before?: number) {
  const changed =
    ids === 'all'
      ? read
        ? stmt('UPDATE notifications SET read_at = ? WHERE read_at IS NULL AND sent_at <= ?').run(now, before ?? now).changes
        : 0
      : db.transaction(() => {
          const one = read
            ? stmt('UPDATE notifications SET read_at = ? WHERE id = ? AND read_at IS NULL')
            : stmt('UPDATE notifications SET read_at = NULL, kept_unread = 1 WHERE id = ? AND read_at IS NOT NULL')
          let n = 0
          for (const id of ids) n += (read ? one.run(now, id) : one.run(id)).changes
          return n
        })()
  if (changed > 0) notify(NOTIFICATIONS)
  return changed
}

/** The app started at a notification's own address: tapped, by a system that opens it without telling the worker. */
export function readNotificationsAt(url: string, now = Date.now()) {
  const changed = stmt('UPDATE notifications SET read_at = ? WHERE url = ? AND read_at IS NULL').run(now, url).changes
  if (changed > 0) notify(NOTIFICATIONS)
  return changed
}

/** What these were about has been read (`postTarget`, `laterTarget`, `noteTarget`): so are they. Never throws. */
export function readNotificationsAbout(targets: string[], now = Date.now()) {
  if (targets.length === 0) return 0
  try {
    const one = stmt('UPDATE notifications SET read_at = ? WHERE target = ? AND read_at IS NULL')
    const changed = db.transaction(() => targets.reduce((n, t) => n + one.run(now, t).changes, 0))()
    if (changed > 0) notify(NOTIFICATIONS)
    return changed
  } catch (e) {
    console.error('notifications:', e)
    return 0
  }
}

/**
 * Reply notifications about threads in this channel (or every channel) read: "Mark read", "Mark all
 * read". `before`: only those sent up to then (a Mark all read sent late).
 */
export function readReplyNotifications(channelId?: string, now = Date.now(), before?: number) {
  try {
    const changed = channelId
      ? stmt(
          `UPDATE notifications SET read_at = ? WHERE kind = 'reply' AND read_at IS NULL AND sent_at <= ? AND target IN
             (SELECT 'thread:' || id FROM messages WHERE channel_id = ? AND thread_id IS NULL)`,
        ).run(now, before ?? now, channelId).changes
      : stmt(`UPDATE notifications SET read_at = ? WHERE kind = 'reply' AND read_at IS NULL AND sent_at <= ?`).run(now, before ?? now).changes
    if (changed > 0) notify(NOTIFICATIONS)
  } catch (e) {
    console.error('notifications:', e)
  }
}

/** Every Read later reminder read: the list was opened. */
export function readLaterNotifications(now = Date.now()) {
  try {
    if (stmt(`UPDATE notifications SET read_at = ? WHERE target LIKE 'later:%' AND read_at IS NULL`).run(now).changes > 0)
      notify(NOTIFICATIONS)
  } catch (e) {
    console.error('notifications:', e)
  }
}

/** What became of a to-do alert's to-do. `moved`: its day or time changed (`when` says to what). */
export type TodoState = { state: 'open' | 'done' | 'gone' } | { state: 'moved'; when: string | null }

export type NotificationItem = {
  id: number
  kind: NotificationKind
  title: string
  body: string
  url: string // where a tap goes: for a to-do, where it is now
  day: string // YYYY-MM-DD it was sent
  time: string // HH:MM
  read: boolean
  todo?: TodoState
}

/** Calendar link to a to-do on its day, open beside it (as the alert's own). */
export const todoUrl = (day: string, noteId: string, line: number) =>
  calendarHref({ view: 'day', date: day }, `t:${noteId}:${line}`)

/**
 * The to-do an alert was about, now: in the same note with the same words (the nearest to its old
 * line, if the words are there twice). Lines move as the note is edited, so not by line alone.
 */
export function findTodo(ref: TodoRef, todos: TodoLine[]) {
  let best: TodoLine | null = null
  for (const t of todos) {
    if (t.noteId !== ref.noteId || fieldsOf(t).text !== ref.words) continue
    if (!best || Math.abs(t.line - ref.line) < Math.abs(best.line - ref.line)) best = t
  }
  return best
}

function todoNow(ref: TodoRef, todos: TodoLine[], today: string): { todo: TodoState; url?: string } {
  const t = findTodo(ref, todos)
  if (!t) return { todo: { state: 'gone' } }
  const f = fieldsOf(t)
  const url = f.day ? todoUrl(f.day, t.noteId, t.line) : '/todo'
  if (t.done) return { todo: { state: 'done' }, url }
  if (f.day !== ref.day || f.start !== ref.start) return { todo: { state: 'moved', when: whenLabel(f, today) }, url }
  return { todo: { state: 'open' }, url }
}

/**
 * Unread to-do alerts whose to-do is done, moved or gone: read (checked with the to-do alerts'
 * timer, so the bell's dot goes without the page being opened). Never throws.
 */
export function readSettledTodoAlerts(todos: TodoLine[], now = Date.now()) {
  try {
    const rows = stmt(`SELECT id, ref FROM notifications WHERE kind = 'todo' AND ref IS NOT NULL AND read_at IS NULL AND kept_unread = 0`).all() as {
      id: number
      ref: string
    }[]
    if (rows.length === 0) return 0
    const today = ymd(new Date(now))
    const settled = rows.filter((r) => {
      try {
        return todoNow(JSON.parse(r.ref) as TodoRef, todos, today).todo.state !== 'open'
      } catch {
        return false
      }
    })
    return settled.length ? setNotificationsRead(settled.map((r) => r.id), true, now) : 0
  } catch (e) {
    console.error('notifications:', e)
    return 0
  }
}

type Row = { id: number; kind: NotificationKind; title: string; body: string; url: string; ref: string | null; sent_at: number; read_at: number | null; kept_unread: number }

/** Newest first. A to-do alert found settled (its to-do done, moved or gone) is marked read on the way. */
export function listNotifications(now = Date.now(), todos?: TodoLine[]): NotificationItem[] {
  const rows = stmt(
    `SELECT id, kind, title, body, url, ref, sent_at, read_at, kept_unread FROM notifications
     WHERE sent_at >= ? ORDER BY sent_at DESC, id DESC LIMIT ?`,
  ).all(now - KEEP_MS, LIMIT) as Row[]
  const today = ymd(new Date(now))
  let all = todos
  const settled: number[] = []
  const items = rows.map((r) => {
    const sent = new Date(r.sent_at)
    const item: NotificationItem = {
      id: r.id,
      kind: r.kind,
      title: r.title,
      body: r.body,
      url: r.url,
      day: ymd(sent),
      time: hm(sent),
      read: r.read_at !== null,
    }
    if (r.kind === 'todo' && r.ref) {
      try {
        const now = todoNow(JSON.parse(r.ref) as TodoRef, (all ??= allTodos()), today)
        item.todo = now.todo
        if (now.url) item.url = now.url
        if (!item.read && !r.kept_unread && now.todo.state !== 'open') {
          item.read = true
          settled.push(r.id)
        }
      } catch {}
    }
    return item
  })
  if (settled.length) setNotificationsRead(settled, true, now)
  return items
}
