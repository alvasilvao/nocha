// Read later's states: a saved link is to read,
// read (done_at), or archived (archived_at: put away without reading). A reminder (remind_at) brings it
// back on top of the list with a push, archived or not, once. Server only.
import { notify } from './bus.server'
import { articleOf, saveArticle } from './article.server'
import { stmt } from './db.server'
import { hashOf, readNoteFile, saveNote } from './notes.server'
import { captureToToday } from './voice.server'
import { dailyId } from './periodic.server'
import { refreshTitle } from './link-titles.server'
import { pushSavedReminder } from './push.server'

const MAX_AHEAD_MS = 366 * 86_400_000

const rowOf = (id: number) =>
  stmt("SELECT id, channel_id, COALESCE(page_title, title, url) AS title FROM saved WHERE id = ? AND kind = 'read'").get(id) as
    | { id: number; channel_id: string | null; title: string }
    | undefined

// ── The daily note ───────────────────────────────────────────────────────────────────────
// Saving a link adds it to that day's note, so the day shows what was put aside. The list itself stays
// in the database: ticking or archiving a link changes nothing in the note.

const target = (url: string) => (/[()]/.test(url) ? `(<${url}>)` : `(${url})`)
const isLineOf = (line: string, url: string) => /^- (\d\d:\d\d )?📖 \[/.test(line) && line.includes(`]${target(url)}`)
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
      `SELECT COALESCE(s.page_title, s.title) AS title, c.name AS channel, s.article FROM saved s
       LEFT JOIN channels c ON c.id = s.channel_id WHERE s.kind = 'read' AND s.url = ?`,
    ).get(url) as { title: string; channel: string | null; article: string | null } | undefined
    if (!r) return // taken off while the title was looked up
    if (readNoteFile(dailyId(d))?.split('\n').some((l) => isLineOf(l, url))) return
    const title = r.title === url ? url.replace(/^https?:\/\/(www\.)?/, '') : r.title
    const article = articleOf(r.article)
    captureToToday(`📖 [${plain(title)}]${target(url)}${r.channel ? ` (from #${r.channel})` : ''}${article ? ` · [[${article}|text]]` : ''}`, d)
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
    if (left.length < lines.length) saveNote(id, left.join('\n'), hashOf(current))
  } catch (e) {
    console.error('read later daily note:', e)
  }
}

/** A link from outside Nocha (shared from another app) on Read later; one already there comes back to read. Its id. */
export function saveLink(
  url: string,
  title: string,
  fetcher?: Parameters<typeof refreshTitle>[1],
  pages?: Parameters<typeof saveArticle>[1],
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
  if (!waiting) void noteSaved(url, fetched)
  return id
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
