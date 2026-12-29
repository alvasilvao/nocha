// What I did each day, for the Activity page (routes/activity.{-$day}.tsx): the words I wrote, in notes and in
// messages, and the to-dos I ticked. Server only.
//
// Notes: counted where I write (the editor, quick capture, to-dos: written.server.ts), not from note_changes, which has every
// autosave, and thread notes that repeat my replies. One row a day and note, kept for good: its words are those
// added less those taken away, so text written, deleted and written again counts once.
// Messages: worked out from the messages themselves. What jobs and agents did is shown for a day, never counted.
import { channelWords } from '#/lib/channel-named'
import { hm, isDay, ymd } from '#/lib/dates'
import type { DayActivity, DayCounts } from '#/lib/activity'
import { messageWords } from '#/lib/words'
import { preview } from './markdown.server'
import { postTitle } from './post-title.server'
import { sourceOf } from './calendar.server'
import { dmOf } from './channels.server'
import { stmt } from './db.server'
import { refresh } from './notes-index.server'
import { allTodos, fieldsOf } from './todos.server'

type Row = { day: string; noteId: string; words: number | null; pasted: number; at: number }

/** Each note I wrote in, by day. `words`: written, without what was pasted; null: not counted yet that day. */
const notesWritten = (from: string, to: string) =>
  (stmt('SELECT day, note_id AS noteId, words, pasted, at FROM written WHERE day >= ? AND day <= ? ORDER BY at DESC').all(from, to) as Row[]).map((r) => {
    const pasted = Math.max(0, r.pasted)
    return { ...r, pasted, words: r.words === null ? null : Math.max(0, r.words - pasted) }
  })

type Sent = { id: number; body: string; channel_id: string; created_at: number; pasted: number | null }

const startOf = (day: string, plus = 0) => {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d + plus).getTime()
}

/** What I sent: replies, and questions to an agent (a note as well). Not a note of mine shown as a post: that's writing in a note. */
const sent = (from: string, to: string) =>
  stmt(
    `SELECT id, body, channel_id, created_at, json_extract(meta, '$.pasted') AS pasted FROM messages
     WHERE author = 'me' AND hidden_at IS NULL AND created_at >= ? AND created_at < ?
       AND (note_id IS NULL OR json_extract(meta, '$.agent') IS NOT NULL)
     ORDER BY created_at DESC`,
  ).all(startOf(from), startOf(to, 1)) as Sent[]

const g = globalThis as { __messageWords?: Map<string, number> }
/** A message's words, without what was pasted. Counted once: the page looks at a year of them. */
function wordsOf(m: Sent) {
  const cache = (g.__messageWords ??= new Map())
  const key = `${m.id}:${m.body.length}`
  let n = cache.get(key)
  if (n === undefined) cache.set(key, (n = messageWords(m.body)))
  return Math.max(0, n - (m.pasted ?? 0))
}

const ticked = () => allTodos().flatMap((t) => (t.done && fieldsOf(t).doneOn ? [{ t, day: fieldsOf(t).doneOn! }] : []))

/** The days from `from` to `to` I did something on, and how much. */
export function activityDays(from: string, to: string): DayCounts[] {
  const days = new Map<string, DayCounts>()
  const at = (day: string) => {
    let d = days.get(day)
    if (!d) days.set(day, (d = { day, noteWords: 0, notes: 0, messageWords: 0, messages: 0, todos: 0 }))
    return d
  }
  for (const n of notesWritten(from, to)) {
    const d = at(n.day)
    d.notes++
    d.noteWords += n.words ?? 0
  }
  for (const m of sent(from, to)) {
    const d = at(ymd(new Date(m.created_at)))
    d.messages++
    d.messageWords += wordsOf(m)
  }
  for (const x of ticked()) if (x.day >= from && x.day <= to) at(x.day).todos++
  return [...days.values()].sort((a, b) => (a.day < b.day ? -1 : 1))
}

/** The first day words in notes were counted: before it only which notes is known. */
export const countedSince = () => (stmt('SELECT MIN(day) FROM written WHERE words IS NOT NULL', true).get() as string | null) ?? null

/** One day: what I wrote in and sent, the to-dos I ticked, and what jobs and agents posted. */
export function activityDay(day: string): DayActivity {
  if (!isDay(day)) throw new Error('Days are YYYY-MM-DD')
  const there = refresh()
  const channels = new Map(
    (stmt('SELECT id, name, label, icon, bot_label, bot_icon FROM channels').all() as { id: string; name: string; label: string; icon: string | null; bot_label: string | null; bot_icon: string | null }[]).map((c) => [c.id, c]),
  )
  const where = (id: string) => {
    const c = channels.get(id)
    return dmOf(id, c?.bot_label ?? null, c?.bot_icon ?? null)?.label ?? channelWords(c?.name ?? id)
  }
  const notes = notesWritten(day, day).map((n) => ({
    id: n.noteId,
    title: n.noteId.slice(n.noteId.lastIndexOf('/') + 1),
    folder: n.noteId.includes('/') ? n.noteId.slice(0, n.noteId.lastIndexOf('/')) : '',
    there: there.has(n.noteId),
    time: hm(new Date(n.at)),
    words: n.words,
    pasted: n.pasted,
  }))
  const messages = sent(day, day).map((m) => ({
    id: m.id,
    text: preview(m.body.replace(/^\s*>.*$/gm, '')) || preview(m.body),
    where: where(m.channel_id),
    time: hm(new Date(m.created_at)),
    words: wordsOf(m),
    pasted: Math.max(0, m.pasted ?? 0),
  }))
  const todos = ticked()
    .filter((x) => x.day === day)
    .map(({ t }) => ({ text: preview(fieldsOf(t).text), noteId: t.noteId, source: sourceOf(t.noteId) }))
  const theirs = (replies: boolean) => `FROM messages WHERE author != 'me' AND hidden_at IS NULL AND thread_id IS ${replies ? 'NOT ' : ''}NULL AND created_at >= ? AND created_at < ?`
  const span = [startOf(day), startOf(day, 1)]
  const posts = (stmt(`SELECT id, body, channel_id, created_at ${theirs(false)} ORDER BY created_at DESC`).all(...span) as Sent[]).map((m) => ({
    id: m.id,
    text: postTitle(m.body, channels.get(m.channel_id)),
    where: where(m.channel_id),
    time: hm(new Date(m.created_at)),
  }))
  const answers = stmt(`SELECT COUNT(*) ${theirs(true)}`, true).get(...span) as number
  const dictatedMs = (stmt('SELECT SUM(audio_ms) FROM transcriptions WHERE ok AND created_at >= ? AND created_at < ?', true).get(...span) as number | null) ?? 0
  return { day, notes, messages, todos, posts, answers, dictatedMs }
}
