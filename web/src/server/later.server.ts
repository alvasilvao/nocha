// Read later (functions/saved.ts): its list, and its states: a saved link is to read,
// read (done_at), or archived (archived_at: put away without reading). A reminder (remind_at) brings it
// back on top of the list with a push, archived or not, once. Server only.
import { notify } from './bus.server'
import { articleOf, saveArticle } from './article.server'
import { stmt } from './db.server'
import { previewOfUrl } from './link-previews.server'
import { LATER, laterLines } from './later-lines.server'
import { links, preview, renderMarkdown, shortUrl } from './markdown.server'
import { messageById } from './message-actions.server'
import { hashOf, readNoteFile, saveNote } from './notes.server'
import { captureToToday } from './voice.server'
import { dailyId } from './periodic.server'
import { refreshTitle } from './link-titles.server'
import { pushSavedReminder } from './push.server'
import { shortWhen } from '#/lib/dates'
import { channelWords } from '#/lib/channel-named'

const MAX_AHEAD_MS = 366 * 86_400_000

const rowOf = (id: number) =>
  stmt("SELECT id, channel_id, COALESCE(page_title, title, url) AS title FROM saved WHERE id = ? AND kind = 'read'").get(id) as
    | { id: number; channel_id: string | null; title: string }
    | undefined

// ── The daily note ───────────────────────────────────────────────────────────────────────
// Saving a link adds it to that day's note, tagged #later as one typed there is (later-tags.server.ts), so the day
// shows what was put aside. The list itself stays in the database: ticking or archiving a link changes nothing in the note.

const target = (url: string) => (/[()]/.test(url) ? `(<${url}>)` : `(${url})`)
/** A line saving the link wrote, with nothing of mine added to it. Until 0.5.12 they had a 📖 in front and no tag. */
function isLineOf(line: string, url: string) {
  const at = line.indexOf(`]${target(url)}`)
  if (at < 0) return false
  if (/^- (\d\d:\d\d )?📖 \[/.test(line)) return true
  const after = line.slice(at + 1 + target(url).length)
  return /^- \d\d:\d\d \[(\\.|[^\]\\])*$/.test(line.slice(0, at)) && /^( \(from [^)]*\))?( · \[\[[^\]]*\]\])? #later$/.test(after)
}
// A page's title is a stranger's text: nothing in it may become a link, a tag, a tag of HTML or a highlight.
const plain = (s: string) => s.replace(/\s+/g, ' ').trim().replace(/[\\`*_[\]<>#=~|]/g, '\\$&')

/** Whether the link is waiting on Read later (saving it again then is nothing new). */
export const isToRead = (url: string) =>
  Boolean(stmt("SELECT 1 FROM saved WHERE kind = 'read' AND url = ? AND done_at IS NULL AND archived_at IS NULL").get(url))

/** Adds the line to today's note, once the page's title (and text) has been fetched. Never throws. */
export async function noteSaved(url: string, fetched: Promise<unknown>, d = new Date()) {
  await fetched.catch(() => {})
  try {
    const r = stmt(
      `SELECT COALESCE(s.page_title, s.title) AS title, c.name AS channel, c.bot_label, s.article FROM saved s
       LEFT JOIN channels c ON c.id = s.channel_id WHERE s.kind = 'read' AND s.url = ?`,
    ).get(url) as { title: string; channel: string | null; bot_label: string | null; article: string | null } | undefined
    if (!r) return // taken off while the title was looked up
    const today = readNoteFile(dailyId(d)) ?? ''
    if (today.split('\n').some((l) => isLineOf(l, url)) || laterLines(today).some((l) => links(l).some((k) => k.url === url))) return
    const title = r.title === url ? url.replace(/^https?:\/\/(www\.)?/, '') : r.title
    const article = articleOf(r.article)
    const { id } = captureToToday(`[${plain(title)}]${target(url)}${r.channel ? ` (from ${channelWords(r.channel, r.bot_label)})` : ''}${article ? ` · [[${article}|text]]` : ''} #${LATER}`, d)
    // Known to later-tags.server.ts as put there by the tag: taking the tag out takes the link off.
    stmt('INSERT INTO later_tags (note_id, url, added) VALUES (?, ?, 1) ON CONFLICT DO UPDATE SET added = 1').run(id, url)
  } catch (e) {
    console.error('read later daily note:', e)
  }
}

/** Takes the line out of the note of the day it was saved (the link was taken off the list). Never throws. */
export function unnoteSaved(url: string, savedAt: number) {
  try {
    const id = dailyId(new Date(savedAt))
    const current = readNoteFile(id)
    if (current === null) return
    const lines = current.split('\n')
    const left = lines.filter((l) => !isLineOf(l, url))
    if (left.length === lines.length) return
    saveNote(id, left.join('\n'), hashOf(current))
    // Its tag went with it: later-tags.server.ts must not take the link off again if it's saved anew by then.
    stmt('DELETE FROM later_tags WHERE note_id = ? AND url = ?').run(id, url)
  } catch (e) {
    console.error('read later daily note:', e)
  }
}

/** Takes a link off the list (one already read stays among those read), and its line out of its day's note. */
export function removeLink(url: string) {
  const gone = stmt(`DELETE FROM saved WHERE kind = 'read' AND url = ? AND done_at IS NULL RETURNING created_at, channel_id`).get(url) as
    | { created_at: number; channel_id: string | null }
    | undefined
  if (!gone) return
  unnoteSaved(url, gone.created_at)
  notify(gone.channel_id ?? 'sidebar')
}

/** Saves a link from a message (on: true) or takes it off. Only links that are in the message. */
export function saveMessageLink(messageId: number, url: string, on: boolean) {
  const m = messageById(messageId)
  if (!m) throw new Error('No such message')
  const link = links(m.body).find((l) => l.url === url)
  if (!link) throw new Error('That link is not in the message')
  if (!on) {
    removeLink(link.url)
  } else {
    const waiting = isToRead(link.url)
    stmt(
      `INSERT INTO saved (kind, message_id, channel_id, url, title, created_at) VALUES ('read', ?, ?, ?, ?, ?)
       ON CONFLICT(url) WHERE kind = 'read' DO UPDATE SET
         message_id = excluded.message_id, channel_id = excluded.channel_id, title = excluded.title,
         created_at = CASE WHEN done_at IS NULL THEN created_at ELSE excluded.created_at END,
         done_at = NULL, archived_at = NULL`,
    ).run(m.id, m.channel_id, link.url, link.title, Date.now())
    // The page's own title, in the background: the list shows the guess until it comes.
    const titled = refreshTitle(link.url).catch(() => {})
    const fetched = titled.then(() => saveArticle(link.url))
    if (!waiting) void noteSaved(link.url, fetched)
  }
  notify(m.channel_id)
}

/** A link from outside Nocha (shared from another app, or typed on the page) on Read later; one already there comes back to read. Its id.
 *  `inNote`: it's in a note already (later-tags.server.ts), so today's gets no line for it. */
export function saveLink(
  url: string,
  title: string,
  fetcher?: Parameters<typeof refreshTitle>[1],
  pages?: Parameters<typeof saveArticle>[1],
  { inNote = false } = {},
) {
  if (!/^https?:\/\/\S+$/.test(url) || url.length > 4000) throw new Error('Not a web address')
  const waiting = isToRead(url)
  const { id } = stmt(
    `INSERT INTO saved (kind, url, title, created_at) VALUES ('read', ?, ?, ?)
     ON CONFLICT(url) WHERE kind = 'read' DO UPDATE SET
       title = COALESCE(NULLIF(saved.title, ''), excluded.title),
       created_at = CASE WHEN done_at IS NULL AND archived_at IS NULL THEN created_at ELSE excluded.created_at END,
       done_at = NULL, archived_at = NULL
     RETURNING id`,
  ).get(url, title.slice(0, 500) || url, Date.now()) as { id: number }
  notify('sidebar')
  // The page's own title, in the background.
  const titled = refreshTitle(url, fetcher).catch(() => {})
  const fetched = titled.then(() => saveArticle(url, pages))
  if (!waiting && !inNote) void noteSaved(url, fetched)
  return id
}

/** Marks a link read (done: true), or puts it back (done: false). */
export function setDone(id: number, done: boolean) {
  const row = stmt('SELECT channel_id FROM saved WHERE id = ?').get(id) as { channel_id: string | null } | undefined
  if (!row) throw new Error('No such item')
  // Read: its reminder is done with too (one still coming is dropped); off the archive either way.
  stmt(
    `UPDATE saved SET done_at = ?, archived_at = NULL,
       remind_at = CASE WHEN ? THEN NULL ELSE remind_at END, reminded_at = CASE WHEN ? THEN NULL ELSE reminded_at END
     WHERE id = ?`,
  ).run(done ? Date.now() : null, done ? 1 : 0, done ? 1 : 0, id)
  notify(row.channel_id ?? 'sidebar')
}

/** Archives a link (on: true) or puts it back on the list. */
export function setArchived(id: number, on: boolean) {
  const r = rowOf(id)
  if (!r) throw new Error('No such link')
  stmt('UPDATE saved SET archived_at = ?, done_at = CASE WHEN ? THEN NULL ELSE done_at END WHERE id = ?').run(on ? Date.now() : null, on ? 1 : 0, id)
  notify(r.channel_id ?? 'sidebar')
}

/** Sets a link's reminder (it comes back to read, on top, at that time) or clears it (null). */
export function setSavedReminder(id: number, at: number | null) {
  const r = rowOf(id)
  if (!r) throw new Error('No such link')
  if (at !== null && (!Number.isSafeInteger(at) || at < Date.now() - 60_000 || at > Date.now() + MAX_AHEAD_MS))
    throw new Error('Pick a time in the next year')
  stmt('UPDATE saved SET remind_at = ?, reminded_at = NULL WHERE id = ?').run(at, id)
  notify(r.channel_id ?? 'sidebar')
  if (at !== null && at <= Date.now()) void fireSavedReminders()
}

/**
 * Due reminders on saved links: each comes back to read (out of the archive, not read), with one push.
 * Never throws.
 */
export async function fireSavedReminders(now = Date.now()) {
  try {
    const due = stmt(
      `UPDATE saved SET reminded_at = ?, archived_at = NULL, done_at = NULL
       WHERE kind = 'read' AND remind_at IS NOT NULL AND remind_at <= ? AND reminded_at IS NULL
       RETURNING id, channel_id, COALESCE(page_title, title, url) AS title`,
    ).all(now, now) as { id: number; channel_id: string | null; title: string }[]
    for (const d of due) {
      notify(d.channel_id ?? 'sidebar')
      await pushSavedReminder(d.id, d.title)
    }
    return due.length
  } catch (e) {
    console.error('read later reminders:', e)
    return 0
  }
}

// ── The list ─────────────────────────────────────────────────────────────────────────────
// (To-do used to live here too, as saved messages; it's checkboxes in the notes now: functions/todos.ts.
// Old 'todo' rows stay in the table, unused.)

type SavedKind = 'todo' | 'read'

export type SavedItem = {
  id: number
  kind: SavedKind
  messageId: number | null // null once the message is gone; the to-do keeps its copy
  channel: { id: string; name: string; icon: string } | null // null: shared from another app, or typed on the page
  html: string // todo: the saved message
  preview: string // todo: one line of it; read: the page's title, else the link's
  url: string | null // read
  article: string | null // read: the note holding its text, if there is one
  domain: string | null // read
  savedWhen: string
  done: boolean
  archived: boolean
  /** Its reminder: when, and whether it came due (the link came back on top). */
  remind: { at: number; fired: boolean } | null
  /** The page's picture, from its preview (server/link-previews.server.ts). */
  image: string | null
}

type SavedRow = {
  id: number
  kind: SavedKind
  message_id: number | null
  channel_id: string | null
  channel_name: string | null
  channel_icon: string | null
  body: string | null
  url: string | null
  title: string | null
  page_title: string | null
  created_at: number
  done_at: number | null
  archived_at: number | null
  remind_at: number | null
  reminded_at: number | null
  article: string | null
}

/** The links on the list, archived ones too: each one's 📖, and Remove in its menu (lib/read-later.ts). */
export const savedUrls = () => stmt("SELECT url FROM saved WHERE kind = 'read' AND done_at IS NULL ORDER BY id DESC LIMIT 1000", true).all() as string[]

/** How many links are to read, and the one on top (the side panel). */
export function toReadSummary() {
  return stmt(`SELECT COUNT(*) AS n, (SELECT COALESCE(page_title, title, body) FROM saved WHERE kind = 'read' AND done_at IS NULL
                  AND archived_at IS NULL ORDER BY COALESCE(reminded_at, created_at) DESC, id DESC LIMIT 1) AS latest
                FROM saved WHERE kind = 'read' AND done_at IS NULL AND archived_at IS NULL`)
    .get() as { n: number; latest: string | null }
}

/**
 * Read later: everything to read (one whose reminder came due on top, then newest first), the
 * archived (most recently put away first) and the 50 most recently read.
 */
export function savedLists() {
  const kind: SavedKind = 'read'
  const select = `SELECT s.*, c.name AS channel_name, c.icon AS channel_icon
                  FROM saved s LEFT JOIN channels c ON c.id = s.channel_id WHERE s.kind = ?`
  const open = stmt(
    `${select} AND s.done_at IS NULL AND s.archived_at IS NULL
     ORDER BY COALESCE(s.reminded_at, s.created_at) DESC, s.id DESC`,
  ).all(kind) as SavedRow[]
  const archived = stmt(`${select} AND s.done_at IS NULL AND s.archived_at IS NOT NULL ORDER BY s.archived_at DESC LIMIT 100`).all(kind) as SavedRow[]
  const done = stmt(`${select} AND s.done_at IS NOT NULL ORDER BY s.done_at DESC LIMIT 50`).all(kind) as SavedRow[]
  const toItem = (r: SavedRow): SavedItem => ({
    id: r.id,
    kind: r.kind,
    messageId: r.message_id,
    channel: r.channel_id ? { id: r.channel_id, name: r.channel_name!, icon: r.channel_icon! } : null,
    html: r.body ? renderMarkdown(r.body) : '',
    preview: r.kind === 'todo' ? preview(r.body ?? '') : (r.page_title ?? r.title ?? ''),
    url: r.url,
    article: articleOf(r.article),
    domain: r.url ? shortUrl(r.url).split('/')[0] : null,
    savedWhen: shortWhen(r.created_at),
    done: r.done_at !== null,
    archived: r.archived_at !== null,
    remind: r.remind_at === null ? null : { at: r.remind_at, fired: r.reminded_at !== null },
    image: r.url ? (previewOfUrl(r.url, r.message_id ?? 0)?.image ?? null) : null,
  })
  return { open: open.map(toItem), archived: archived.map(toItem), done: done.map(toItem) }
}

/** Fetches a saved link's text into the notes (one saved before that was done, or whose fetch failed). */
export async function keepText(id: number) {
  const url = stmt("SELECT url FROM saved WHERE id = ? AND kind = 'read'", true).get(id) as string | undefined
  if (!url) throw new Error('No such link')
  return { article: await saveArticle(url) }
}
