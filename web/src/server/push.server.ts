// Push notifications (Web Push, RFC 8030/8291 with VAPID). Server only.
//
// A device that turned notifications on (/settings) left its subscription here: a URL at its push
// service (Apple's for an iPhone) and its public keys. For a new message that should notify, the
// Nocha encrypts a small payload for each device and POSTs it there; the device's service worker
// (public/sw.js) shows it. The phone never talks to Nocha for this, so it works off the tailnet.
//
import { address } from './address.server'
import { noteSlug } from '../lib/note-links'
import { createHash } from 'node:crypto'
import webpush from 'web-push'
import { stmt } from './db.server'
import { laterTarget, postTarget, recordNotification, setNotificationsRead, threadTarget, noteTarget } from './notifications.server'
import { preview } from './markdown.server'
import { DUE_REMINDER } from './due-reminder.server'
import { readSettings } from './settings.server'
import { UNREAD_REPLY } from './threads.server'
import { inQuietHours } from '#/lib/settings'
import { errorText } from '#/lib/errors'
import { iconUrl as versioned } from '#/lib/icon-version'

/** VAPID keys from the data folder's .env (`npx web-push generate-vapid-keys`). Without them, nothing is sent. */
const vapid = () => ({
  publicKey: process.env.VAPID_PUBLIC_KEY ?? '',
  privateKey: process.env.VAPID_PRIVATE_KEY ?? '',
  // Seen by the push services in clear (Apple asks for one): who sends. A neutral address, so neither
  // my email nor the tailnet's name goes out. Changing it needs no new subscriptions.
  subject: process.env.VAPID_SUBJECT || 'mailto:nocha@example.com',
})
export const pushConfigured = () => !!(vapid().publicKey && vapid().privateKey)
export const vapidPublicKey = () => vapid().publicKey

/** Posts in one channel within this long make one notification ("3 new"). */
const BURST_MS = 5_000
/** A notification not delivered within a day isn't worth a buzz any more. */
const TTL_S = 24 * 3600

export type Subscription = { endpoint: string; keys: { p256dh: string; auth: string } }
/** nid: the notification kept for the page (server/notifications.server.ts): tapping the push marks it read. */
export type Payload = { title: string; body: string; tag: string; url: string; unread: number; icon: string; nid?: number | null }
type Sender = (sub: Subscription, payload: string, options: webpush.RequestOptions) => Promise<{ statusCode: number }>

let sender: Sender = (sub, payload, options) =>
  webpush.sendNotification(sub, payload, { ...options, vapidDetails: vapid(), timeout: 10_000 })
/** Tests: replaces the HTTP call to the push service; `waits`, the pauses between tries. */
export const setSender = (s: Sender, waits = RETRY_WAITS_MS) => {
  sender = s
  retryWaits = waits
}

/**
 * A push service that's busy (429), failing (5xx) or out of reach gets two more tries, a little
 * later each (its Retry-After if it says one, up to a minute): one bad moment shouldn't lose a
 * notification. 4xx answers other than 429 are final.
 */
const RETRY_WAITS_MS = [2_000, 15_000]
let retryWaits = RETRY_WAITS_MS
const worthRetrying = (status: number) => status === 0 || status === 429 || status >= 500

async function sendWithRetries(sub: Subscription, payload: string, options: webpush.RequestOptions) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await sender(sub, payload, options)
    } catch (e) {
      const err = e as { statusCode?: number; headers?: Record<string, string> }
      const status = err.statusCode ?? 0
      if (attempt >= retryWaits.length || !worthRetrying(status)) throw e
      const after = Number(err.headers?.['retry-after'])
      const wait = Number.isFinite(after) && after > 0 ? Math.min(after * 1000, 60_000) : retryWaits[attempt]
      await new Promise((r) => setTimeout(r, wait).unref?.())
    }
  }
}

// ── Devices ───────────────────────────────────────────────────────────────────────────────────

const B64URL = /^[A-Za-z0-9_-]+={0,2}$/

/**
 * Hosts of the push services browsers use. A subscription elsewhere is refused: Nocha POSTs to
 * every subscription on each post, and mustn't be pointed at other machines (tailnet, localhost).
 */
const PUSH_HOSTS = [/^web\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^[a-z0-9-]+\.notify\.windows\.com$/]
const isPushHost = (host: string) => PUSH_HOSTS.some((h) => h.test(host.toLowerCase()))

/** Checks what a page sent as its subscription. Throws on anything that isn't one. */
export function checkSubscription(raw: unknown): Subscription & { label: string } {
  const r = (raw ?? {}) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown }; label?: unknown }
  const endpoint = String(r.endpoint ?? '')
  let url: URL
  try {
    url = new URL(endpoint)
  } catch {
    throw new Error('Not a push subscription: bad endpoint')
  }
  if (url.protocol !== 'https:' || endpoint.length > 2000 || url.port || url.username || !isPushHost(url.hostname))
    throw new Error('Not a push subscription: bad endpoint')
  const p256dh = String(r.keys?.p256dh ?? '')
  const auth = String(r.keys?.auth ?? '')
  if (!B64URL.test(p256dh) || !B64URL.test(auth) || p256dh.length > 200 || auth.length > 100)
    throw new Error('Not a push subscription: bad keys')
  return { endpoint, keys: { p256dh, auth }, label: String(r.label ?? '').slice(0, 60) }
}

/** `session`: the device's sign-in (auth.server.ts sessionHash), null for this computer. */
export function saveSubscription(raw: unknown, session: string | null = null) {
  const s = checkSubscription(raw)
  stmt(
    `INSERT INTO push_subscriptions (endpoint, p256dh, auth, label, created_at, session_hash) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, label = excluded.label,
       session_hash = excluded.session_hash, errors = 0, last_error = NULL`,
  ).run(s.endpoint, s.keys.p256dh, s.keys.auth, s.label, Date.now(), session)
}

/** A device that has notifications on opened Nocha: they go with the sign-in it has now. False: Nocha
 * doesn't have it (removed in the list), so it should turn itself off. */
export const claimSubscription = (endpoint: string, session: string | null) =>
  stmt('UPDATE push_subscriptions SET session_hash = ? WHERE endpoint = ?').run(session, endpoint).changes > 0

/** Only devices still let in: this computer, or one whose sign-in is good (not removed, signed out or run out). */
const LET_IN = `(session_hash IS NULL OR EXISTS (SELECT 1 FROM sessions s WHERE s.token_hash = session_hash AND s.expires_at >= ?))`

export const deleteSubscription = (endpoint: string) =>
  stmt('DELETE FROM push_subscriptions WHERE endpoint = ?').run(endpoint).changes > 0

export type Device = { endpoint: string; label: string; createdAt: number; lastOkAt: number | null; lastError: string | null }
export const listDevices = (): Device[] =>
  stmt(
      `SELECT endpoint, label, created_at AS createdAt, last_ok_at AS lastOkAt, last_error AS lastError
       FROM push_subscriptions WHERE ${LET_IN} ORDER BY created_at`,
    )
    .all(Date.now()) as Device[]

// ── What notifies ─────────────────────────────────────────────────────────────────────────────

type Row = {
  id: number
  channel_id: string
  thread_id: number | null
  author: string
  body: string
  hidden_at: number | null
  icon: string
  label: string
  push: number
  muted: number
}

const rowOf = (id: number) =>
  stmt(
    `SELECT m.id, m.channel_id, m.thread_id, m.author, m.body, m.hidden_at, c.icon, c.label, c.push, c.muted
     FROM messages m JOIN channels c ON c.id = m.channel_id WHERE m.id = ?`,
  ).get(id) as Row | undefined

/**
 * Whether a message just stored should notify: not mine, not hidden, in a channel whose 🔔 is on
 * and that isn't muted. (postMessage calls this only for a row it inserted: a first post, a new
 * version, a reply. The same version sent again, my edits and mark-unread never get here.)
 */
export function shouldPush(id: number) {
  const m = rowOf(id)
  return !!m && m.author !== 'me' && m.hidden_at === null && m.push === 1 && m.muted === 0
}

/** Unread over every channel that isn't muted (posts, thread answers, due reminders): the app icon's number. */
export function unreadTotal() {
  return (
    (stmt(
      `SELECT COALESCE(SUM(n), 0) FROM (
         SELECT (SELECT COUNT(*) FROM messages m WHERE m.channel_id = c.id AND m.thread_id IS NULL
                   AND m.hidden_at IS NULL AND m.id > COALESCE(r.last_read_id, 0))
              + (SELECT COUNT(*) FROM messages t WHERE t.channel_id = c.id AND ${UNREAD_REPLY})
              + (SELECT COUNT(*) FROM reminders rm JOIN messages rp ON rp.id = rm.message_id
                   WHERE rp.channel_id = c.id AND ${DUE_REMINDER}) AS n
         FROM channels c LEFT JOIN reads r ON r.channel_id = c.id WHERE c.muted = 0)`,
      true,
    ).get() as number) ?? 0
  )
}

function iconUrl() {
  return versioned(`/icons/icon-${readSettings().palette}-192.png`)
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const WEEKDAY = '(?:mon|tue|wed|thu|fri|sat|sun)(?:day|sday|nesday|rsday|urday)?\\b'
const DATE = `(?:${WEEKDAY}|\\d{4}-\\d{2}-\\d{2}\\b)`
/** " — Tuesday 2026-12-15", " — Tue 15 Dec 12:00" at the end of a heading. */
const TRAILING_DATE = new RegExp(`\\s*[—–-]\\s*${DATE}[^—–]*$`, 'iu')
/** A heading that is only a date once the channel's name is gone. */
const ONLY_DATE = new RegExp(`^${DATE}[^—–]*$`, 'iu')

/**
 * A notification's text under the channel's name: the post's heading without what the title or the
 * phone already says (the channel's emoji and name, the date). If nothing is left, as in a daily
 * digest headed "⚽ Football — Monday 14 December", the line after the heading (its summary) instead.
 */
export function notificationText(md: string, icon: string, label: string) {
  let text = preview(md)
  if (icon) text = text.replace(new RegExp(`^${escape(icon)}\\s*`, 'u'), '')
  if (label) text = text.replace(new RegExp(`^${escape(label)}(?=$|\\s*[—–:·-])`, 'iu'), '')
  text = text.replace(/^[\s—–:·-]+/u, '').replace(TRAILING_DATE, '')
  if (ONLY_DATE.test(text)) text = ''
  if (text) return text
  // The digest's summary: the first line after the heading that isn't a heading itself.
  const lines = md.split('\n').map((l) => l.trim()).filter(Boolean)
  const after = lines.slice(lines.findIndex((l) => l.startsWith('# ')) + 1).find((l) => !l.startsWith('#'))
  return (after && preview(after)) || preview(md)
}

/** A burst's messages as they are now (a version replaced within it: the new one), oldest first, none hidden. */
function burstRows(ids: number[]) {
  const current = (id: number) => (stmt('SELECT new_id FROM message_moves WHERE old_id = ?', true).get(id) as number | undefined) ?? id
  return [...new Set(ids.map(current))].map(rowOf).filter((r): r is Row => !!r && r.hidden_at === null)
}

// A push service refuses payloads over ~4 KB: keep every field short (a label has no limit).
const labelOf = (m: Row) => `${m.icon} ${m.label}`.slice(0, 80)
const textOf = (m: Row) => notificationText(m.body, m.icon, m.label) || 'New message'

/** The notification for the newest of `rows` (one channel's new posts), or null if there are none. */
function payloadFor(rows: Row[]): Payload | null {
  const m = rows.at(-1)
  if (!m) return null
  const text = textOf(m)
  return {
    title: labelOf(m),
    body: rows.length > 1 ? `${rows.length} new · ${text}` : text,
    tag: m.channel_id,
    url: `/messages/${m.id}`,
    unread: unreadTotal(),
    icon: iconUrl(),
  }
}

/**
 * The burst's thread replies, one notification per thread (its newest reply, "3 new · …" counting
 * all that's unread in it), kept for /notifications and read once the thread is: a swiped-away reply
 * can still be found. New posts aren't kept: they stay unread in their channel. Returns what to
 * push for each thread; a later one replaces the earlier (same tag, same kept row).
 */
function recordReplies(rows: Row[]) {
  const byThread = new Map<number, Row[]>()
  for (const r of rows) if (r.thread_id) byThread.set(r.thread_id, [...(byThread.get(r.thread_id) ?? []), r])
  const payloads: Payload[] = []
  const unread = stmt(`SELECT COUNT(*) FROM messages t WHERE t.thread_id = ? AND ${UNREAD_REPLY}`, true)
  for (const [thread, replies] of byThread) {
    const m = replies.at(-1)!
    const text = textOf(m)
    const waiting = unread.get(thread) as number
    const count = Math.max(waiting, replies.length)
    const title = `${labelOf(m)} replied`
    const body = count > 1 ? `${count} new · ${text}` : text
    const nid = recordNotification({
      kind: 'reply',
      title,
      body,
      url: `/messages/${m.id}`,
      target: threadTarget(thread),
    })
    // The thread was read while the burst waited (open on screen as the answer came): kept, but read.
    if (nid !== null && waiting === 0) setNotificationsRead([nid])
    payloads.push({ title, body, tag: `${m.channel_id}:thread:${thread}`, url: `/messages/${m.id}`, unread: unreadTotal(), icon: iconUrl(), nid })
  }
  return payloads
}

// ── Sending ───────────────────────────────────────────────────────────────────────────────────

const g = globalThis as unknown as {
  __nochaPushBursts?: Map<string, { ids: number[]; timer: ReturnType<typeof setTimeout> }>
  __nochaPushExit?: boolean
}
const bursts = (g.__nochaPushBursts ??= new Map())

// A stop (a deploy) while a burst waits: sent now, so its replies are still kept for /notifications
// (that's at once; the push itself goes if there's time before the exit, db.server.ts).
if (!g.__nochaPushExit) {
  g.__nochaPushExit = true
  for (const sig of ['SIGTERM', 'SIGINT'] as const) process.once(sig, () => void flushAll().catch(() => {}))
}

/**
 * Notify about a message postMessage just inserted, if it should. Waits BURST_MS for more in the
 * same channel, then sends one notification for them all. Never throws: posting mustn't fail
 * because a push did.
 */
export function queuePush(id: number) {
  try {
    // Without VAPID keys nothing is sent, but a reply is still kept for /notifications (flush).
    if (!shouldPush(id)) return
    const channel = rowOf(id)!.channel_id
    const burst = bursts.get(channel)
    if (burst) {
      burst.ids.push(id)
      return
    }
    const timer = setTimeout(() => {
      const b = bursts.get(channel)
      bursts.delete(channel)
      if (b) void flush(b.ids, channel)
    }, BURST_MS)
    timer.unref?.()
    bursts.set(channel, { ids: [id], timer })
  } catch (e) {
    console.error('push:', e)
  }
}

/** Sends now whatever is waiting (tests). */
export async function flushAll() {
  const all = [...bursts.entries()]
  bursts.clear()
  for (const [channel, b] of all) {
    clearTimeout(b.timer)
    await flush(b.ids, channel)
  }
}

/**
 * Quiet hours (/settings): new posts don't notify; they stay unread for later (a thread reply is
 * kept on /notifications too). #alerts still does (something broke), and so do reminders
 * (pushReminder: I asked for them).
 */
const quietNow = (channel: string) => channel !== 'alerts' && inQuietHours(readSettings(), new Date())

async function flush(ids: number[], channel: string) {
  try {
    const rows = burstRows(ids)
    // Kept in quiet hours too: silent, but still there to find in the morning.
    const replies = recordReplies(rows)
    if (!pushConfigured() || quietNow(channel)) return
    const urgency = channel === 'alerts' ? 'high' : 'normal'
    // New posts and thread answers are told apart: one for the channel's posts, one for each thread.
    const posts = payloadFor(rows.filter((r) => !r.thread_id))
    for (const payload of [posts, ...replies]) if (payload) await sendToAll(payload, urgency)
  } catch (e) {
    console.error('push:', e)
  }
}

type SubRow = { endpoint: string; p256dh: string; auth: string; session_hash: string | null }

/**
 * The same notification as Declarative Web Push (iOS 18.4+, Safari): the system shows it and opens `navigate`
 * itself. Through the worker (public/sw.js), an iPhone with Nocha in the background only brings it forward, and
 * the worker never hears of the tap (WebKit bugs 268797, 282935). WebKit's parser drops the whole of it, back to the
 * worker, if a URL in it isn't absolute: so no icon (the system uses the app's). The usual fields go along
 * for a system without it. Not `mutable`: that would bring the worker back in. Its cost: a newer one with
 * the same tag doesn't take the earlier one's place (WebKit bug 319860).
 */
const declarative = (p: Payload, origin: string) => ({
  ...p,
  web_push: 8030,
  app_badge: p.unread,
  notification: { title: p.title, body: p.body, tag: p.tag, navigate: new URL(p.url, origin).href },
})

/** Apple's devices get it, but this computer (no sign-in): it may have Nocha open at localhost, not at its address. */
const takesDeclarative = (s: SubRow) => s.session_hash !== null && new URL(s.endpoint).hostname === 'web.push.apple.com'

async function sendToAll(payload: Payload, urgency: webpush.Urgency, only?: string, ttl = TTL_S) {
  const subs = (
    only
      ? stmt(`SELECT endpoint, p256dh, auth, session_hash FROM push_subscriptions WHERE endpoint = ? AND ${LET_IN}`).all(only, Date.now())
      : stmt(`SELECT endpoint, p256dh, auth, session_hash FROM push_subscriptions WHERE ${LET_IN}`).all(Date.now())
  ) as SubRow[]
  const plain = JSON.stringify(payload)
  const origin = subs.some(takesDeclarative) ? address() : null
  const apple = origin ? JSON.stringify(declarative(payload, origin)) : plain
  // A topic (≤ 32 URL-safe chars) lets the push service drop an undelivered older one for the
  // channel. It travels in clear (the payload doesn't), so it's a hash, not the channel's name.
  const topic = createHash('sha256').update(payload.tag).digest('base64url').slice(0, 16)
  const results = await Promise.allSettled(
    subs.map((s) => sendWithRetries({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, takesDeclarative(s) ? apple : plain, { TTL: ttl, urgency, topic })),
  )
  let sent = 0
  results.forEach((r, i) => {
    const endpoint = subs[i].endpoint
    const status = r.status === 'fulfilled' ? r.value.statusCode : ((r.reason as { statusCode?: number })?.statusCode ?? 0)
    if (r.status === 'fulfilled' && status < 300) {
      sent++
      stmt('UPDATE push_subscriptions SET last_ok_at = ?, errors = 0, last_error = NULL WHERE endpoint = ?').run(Date.now(), endpoint)
    } else if (status === 404 || status === 410) {
      // Gone: the app was removed, notifications turned off, or the subscription expired.
      deleteSubscription(endpoint)
    } else {
      const why = r.status === 'rejected' ? errorText(r.reason) : `HTTP ${status}`
      console.error('push: sending failed:', why)
      stmt('UPDATE push_subscriptions SET errors = errors + 1, last_error = ? WHERE endpoint = ?').run(why.slice(0, 300), endpoint)
    }
  })
  return { sent, devices: subs.length }
}

/**
 * A reminder came due: "⏰ Reminder · ⚽ Football" with the post's title, opening it. Sent whatever
 * the channel's 🔔 or mute (I asked for it). Never throws.
 */
export async function pushReminder(messageId: number) {
  try {
    const m = rowOf(messageId)
    if (!m || m.hidden_at !== null) return
    const note = {
      title: `⏰ Reminder · ${m.icon} ${m.label}`.slice(0, 80),
      body: notificationText(m.body, m.icon, m.label) || 'A post you snoozed',
      url: `/messages/${messageId}`,
    }
    const nid = recordNotification({ kind: 'reminder', ...note, target: postTarget(messageId) })
    if (!pushConfigured()) return
    await sendToAll({ ...note, tag: `reminder-${messageId}`, unread: unreadTotal(), icon: iconUrl(), nid }, 'normal')
  } catch (e) {
    console.error('push:', e)
  }
}

/** A note's reminder came due (server/reminders.server.ts): it opens the note. */
export async function pushNoteReminder(noteId: string) {
  try {
    const note = { title: '⏰ Reminder', body: noteId.slice(noteId.lastIndexOf('/') + 1).slice(0, 180), url: `/notes/${noteSlug(noteId)}` }
    const nid = recordNotification({ kind: 'reminder', ...note, target: noteTarget(noteId) })
    if (!pushConfigured()) return
    const tag = `note-reminder-${createHash('sha256').update(noteId).digest('base64url').slice(0, 16)}`
    await sendToAll({ ...note, tag, unread: unreadTotal(), icon: iconUrl(), nid }, 'normal')
  } catch (e) {
    console.error('push:', e)
  }
}

/** A Read later link whose reminder came due (server/later.server.ts): it opens Read later. */
export async function pushSavedReminder(savedId: number, title: string) {
  try {
    const note = { title: '⏰ Read later', body: title.slice(0, 180) || 'A link you saved', url: '/later' }
    const nid = recordNotification({ kind: 'reminder', ...note, target: laterTarget(savedId) })
    if (!pushConfigured()) return
    await sendToAll({ ...note, tag: `later-${savedId}`, unread: unreadTotal(), icon: iconUrl(), nid }, 'normal')
  } catch (e) {
    console.error('push:', e)
  }
}

/**
 * A timed to-do is about to start (server/todo-alerts.server.ts): "⏰ call the dentist" with its
 * time, opening it on the calendar. Like reminders, it comes in quiet hours too (I set its time).
 */
export async function pushTodo(p: { title: string; body: string; tag: string; url: string; nid?: number | null }, ttlS = 15 * 60) {
  if (!pushConfigured()) return { sent: 0, devices: 0 }
  // Kept by the push service while the phone is offline only as long as it's still worth having.
  return sendToAll({ ...p, unread: unreadTotal(), icon: iconUrl() }, 'high', undefined, ttlS)
}

/** The "Send test" button: to one device, or all. */
export async function sendTest(endpoint?: string) {
  if (!pushConfigured()) throw new Error('Notifications aren’t set up on Nocha (VAPID keys in the data folder’s .env)')
  const nid = recordNotification({ kind: 'test', title: 'Nocha', body: 'Test notification ✓', url: '/settings/notifications' })
  return sendToAll(
    { title: 'Nocha', body: 'Test notification ✓', tag: 'test', url: '/settings/notifications', unread: unreadTotal(), icon: iconUrl(), nid },
    'normal',
    endpoint,
  )
}
