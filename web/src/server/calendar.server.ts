// The calendar page: what Nocha already knows, by day. Nothing is stored for it; each source
// stays where it is and is read for the days on screen:
//   - daily notes (Daily/YYYY-MM-DD): the review's `> 🗒` summary and the day's to-dos
//   - to-dos with a date anywhere in the notes: `- [ ] call the dentist 📅 2026-12-20` (the
//     Obsidian Tasks format); a time or timeframe after the date puts it in the day's hours:
//     `- [ ] call the dentist 📅 2026-12-20 14:00-15:00` (lib/todo-fields.ts)
//   - reminders on posts (⏰), at their time
//   - posts from bots on past days, and the runs the scheduler has planned for the days to come
//   - events of outside calendars (Google's and others), read-only (outside-calendars.server.ts)
// Server only.
import { channelHref } from '#/lib/channel-link'
import { fileOf } from './notes-index.server'
import fs from 'node:fs'
import { stmt } from '#/server/db.server'
import { outsideEvents } from '#/server/outside-calendars.server'
import { jobsByName } from '#/server/jobs.server'
import { plannedRuns } from '#/server/runs.server'
import { renderMarkdown } from '#/server/markdown.server'
import { loadsWeb } from '#/server/message-view.server'
import { bodyOf, refresh, splitFrontmatter } from '#/server/notes.server'
import { parseDaily } from '#/server/periodic.server'
import { allTodos, fieldsOf, noteDayOf, todoHtml, type TodoLine } from '#/server/todos.server'
import { noteSlug, plainLinks } from '#/lib/note-links'
import { stripBlockId } from '#/lib/blocks'
import { ymd } from '#/lib/dates'
import { formatTodo, parseTodo } from '#/lib/todo-fields'
import type { TodoFields } from '#/lib/todo-fields'
import { channelWords } from '#/lib/channel-named'

export type CalKind = 'note' | 'todo' | 'reminder' | 'post' | 'job' | 'event'

export type CalItem = {
  id: string // what ?open= names: n:<day>, t:<note>:<line>, r:<message>, p:<message>, j:<job>:<ms>
  day: string // YYYY-MM-DD
  kind: CalKind
  time: number | null // ms; null for all-day things
  end?: number // ms: a to-do with a timeframe
  ref?: { noteId: string; line: number; raw: string } // a to-do's line, to move it
  fields?: TodoFields // a to-do's details, for its editor
  noteDay?: string // a to-do's daily note's day, which it's for without a 📅
  title: string
  html?: string // to-dos: their text as HTML (links work)
  sub?: string
  icon?: string
  href?: string // a Nocha page
  done?: boolean
  color?: string // events: their calendar's
  calendar?: string // events: their calendar's id
  location?: string
  description?: string
}

/** A to-do's due day and its words without the date and time (lib/todo-fields.ts). */
export function dueOf(text: string): { day: string; text: string } | null {
  const f = parseTodo(text)
  return f.day ? { day: f.day, text: f.text } : null
}

/**
 * A to-do's text with a new day and time: `text 📅 2026-12-18 14:00-15:30`, its other details
 * kept. `start` null takes the time off (all day), `end` null keeps a single time.
 */
export function retime(text: string, day: string, start: number | null, end: number | null) {
  return formatTodo({ ...parseTodo(text), day, start, end: start === null ? null : end })
}

/** A post's title: its first `# heading` (or first line), without markdown, emoji kept. */
export function postTitle(body: string) {
  const lines = body.split('\n').map((l) => l.trim()).filter(Boolean)
  const line = lines.find((l) => /^#{1,3}\s/.test(l)) ?? lines[0] ?? ''
  return plainLinks(line)
    .replace(/^#{1,6}\s+/, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`]/g, '')
    .slice(0, 140)
}

/** A title without the emoji it starts with, when the icon shown beside it is that emoji. */
export function withoutIcon(title: string, icon: string | null | undefined) {
  if (!icon) return title
  const t = title.trimStart()
  return t.startsWith(icon) ? t.slice(icon.length).trimStart() : title
}

/** The daily review's one-line summary at the top of a note: `> 🗒 …`. */
export function noteSummary(body: string) {
  const m = /^>\s*🗒\s*(.+)$/mu.exec(splitFrontmatter(body).content)
  return m ? m[1].trim() : null
}

const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** Where a to-do lives, for people: "Tue 15 Dec note" for a daily note, else the note's name. */
export function sourceOf(noteId: string) {
  const d = parseDaily(noteId)
  if (d) return `${SHORT_DAYS[d.getDay()]} ${d.getDate()} ${SHORT_MONTHS[d.getMonth()]} note`
  return noteId.slice(noteId.lastIndexOf('/') + 1)
}

const inRange = (day: string, from: string, to: string) => day >= from && day <= to
const dayOf = (ms: number) => ymd(new Date(ms))

function channelIcons() {
  const rows = stmt('SELECT id, name, icon, bot_label FROM channels').all() as { id: string; name: string; icon: string | null; bot_label: string | null }[]
  return new Map(rows.map((r) => [r.id, r]))
}

function notesFor(from: string, to: string): CalItem[] {
  const out: CalItem[] = []
  // Each daily note's to-dos, grouped once: not every to-do looked at for each day shown.
  const byNote = new Map<string, TodoLine[]>()
  for (const t of allTodos()) {
    const l = byNote.get(t.noteId)
    if (l) l.push(t)
    else byNote.set(t.noteId, [t])
  }
  for (const e of refresh().values()) {
    const d = parseDaily(e.id)
    if (!d) continue
    const day = ymd(d)
    if (!inRange(day, from, to)) continue
    const mine = byNote.get(e.id) ?? []
    const open = mine.filter((t) => !t.done).length
    const done = mine.length - open
    const counts = [open && `${open} to do`, done && `${done} done`].filter(Boolean).join(' · ')
    out.push({
      id: `n:${day}`,
      day,
      kind: 'note',
      time: null,
      title: noteSummary(bodyOf(e)) ?? (e.excerpt || 'Daily note'),
      sub: counts || undefined,
      href: `/notes/${noteSlug(e.id)}`,
    })
  }
  return out
}

function todoItem(t: TodoLine): CalItem {
  const f = fieldsOf(t)
  const [y, mo, d] = (f.day ?? '').split('-').map(Number)
  const ms = (min: number | null) => (f.day && min !== null ? new Date(y, mo - 1, d, 0, min).getTime() : null)
  return {
    id: `t:${t.noteId}:${t.line}`,
    day: f.day ?? '',
    kind: 'todo',
    time: ms(f.start),
    end: ms(f.end) ?? undefined,
    fields: f,
    noteDay: noteDayOf(t),
    title: plainLinks(stripBlockId(f.text)),
    html: todoHtml(f.text),
    ref: { noteId: t.noteId, line: t.line, raw: t.raw },
    done: t.done,
    sub: sourceOf(t.noteId),
    href: `/notes/${noteSlug(t.noteId)}`,
  }
}

/** One to-do, for beside a page (components/TodoSide.tsx); `day` is '' without a date. Null when that line isn't one. */
export function calendarTodo(noteId: string, line: number): CalItem | null {
  const t = allTodos().find((x) => x.noteId === noteId && x.line === line)
  return t ? todoItem(t) : null
}

const dueTodos = (from: string, to: string) =>
  allTodos()
    .filter((t) => {
      const { day } = fieldsOf(t)
      return day && inRange(day, from, to)
    })
    .map(todoItem)

function reminders(fromMs: number, toMs: number, icons: ReturnType<typeof channelIcons>): CalItem[] {
  const rows = stmt(
    `SELECT rm.message_id AS id, rm.due_at, m.body, m.channel_id FROM reminders rm JOIN messages m ON m.id = rm.message_id
     WHERE m.hidden_at IS NULL AND rm.due_at >= ? AND rm.due_at < ? ORDER BY rm.due_at`,
  ).all(fromMs, toMs) as { id: number; due_at: number; body: string; channel_id: string }[]
  const notes = stmt('SELECT note_id, due_at FROM note_reminders WHERE due_at >= ? AND due_at < ?').all(fromMs, toMs) as {
    note_id: string
    due_at: number
  }[]
  const ofNotes: CalItem[] = notes
    .filter((r) => fs.existsSync(fileOf(r.note_id)))
    .map((r) => ({
      id: `rn:${r.note_id}`,
      day: dayOf(r.due_at),
      kind: 'reminder' as const,
      time: r.due_at,
      title: r.note_id.slice(r.note_id.lastIndexOf('/') + 1),
      sub: 'Note',
      icon: '⏰',
      href: `/notes/${noteSlug(r.note_id)}`,
    }))
  return ofNotes.concat(rows.map((r) => ({
    id: `r:${r.id}`,
    day: dayOf(r.due_at),
    kind: 'reminder' as const,
    time: r.due_at,
    title: withoutIcon(postTitle(r.body), icons.get(r.channel_id)?.icon),
    sub: channelWords(icons.get(r.channel_id)?.name ?? r.channel_id, icons.get(r.channel_id)?.bot_label),
    icon: '⏰',
    href: `/messages/${r.id}`,
  })))
}

function posts(fromMs: number, toMs: number, icons: ReturnType<typeof channelIcons>): CalItem[] {
  const rows = stmt(
    `SELECT id, body, channel_id, created_at FROM messages
     WHERE thread_id IS NULL AND hidden_at IS NULL AND author != 'me' AND created_at >= ? AND created_at < ?
     ORDER BY created_at`,
  ).all(fromMs, toMs) as { id: number; body: string; channel_id: string; created_at: number }[]
  return rows.map((r) => {
    const ch = icons.get(r.channel_id)
    return {
      id: `p:${r.id}`,
      day: dayOf(r.created_at),
      kind: 'post' as const,
      time: r.created_at,
      title: withoutIcon(postTitle(r.body), ch?.icon),
      sub: channelWords(ch?.name ?? r.channel_id, ch?.bot_label),
      icon: ch?.icon ?? undefined,
      href: `/messages/${r.id}`,
    }
  })
}

// ── Scheduled runs ───────────────────────────────────────────────────────────────────────────
// bin/nocha-runs works them out (runs.server.ts, lib/scheduler.py); that takes a moment:
// at most every 10 minutes.

const SCHEDULE_TTL_MS = 10 * 60_000
const AHEAD_MS = 400 * 86_400_000
const cache = globalThis as unknown as { __calJobs?: { at: number; runs: { job: string; at: number }[] } }

async function scheduledRuns(): Promise<{ job: string; at: number }[]> {
  if (cache.__calJobs && Date.now() - cache.__calJobs.at < SCHEDULE_TTL_MS) return cache.__calJobs.runs
  let runs: { job: string; at: number }[] = []
  try {
    runs = await plannedRuns(Date.now(), Date.now() + AHEAD_MS)
  } catch {
    // Nothing scheduled here (tests, another machine): no scheduled runs.
  }
  cache.__calJobs = { at: Date.now(), runs }
  return runs
}

async function jobRuns(fromMs: number, toMs: number, icons: ReturnType<typeof channelIcons>): Promise<CalItem[]> {
  const now = Date.now()
  const [runs, jobs] = await Promise.all([scheduledRuns(), jobsByName()])
  return runs
    .filter((r) => r.at >= Math.max(fromMs, now) && r.at < toMs)
    .map((r) => {
      const ch = icons.get(r.job)
      const job = jobs.get(r.job)
      const label = job ? `${job.icon} ${job.label}`.trim() : undefined
      return {
        id: `j:${r.job}:${r.at}`,
        day: dayOf(r.at),
        kind: 'job' as const,
        time: r.at,
        title: withoutIcon(label ?? ch?.name ?? r.job, ch?.icon),
        icon: ch?.icon ?? '⚙️',
        href: ch ? channelHref(r.job) : `/agents#job-${r.job}`,
      }
    })
}

/** Everything from `from` to `to` (days, both included), sorted by day, then all-day things, then by time. */
export async function calendarItems(from: string, to: string): Promise<CalItem[]> {
  const [fy, fm, fd] = from.split('-').map(Number)
  const [ty, tm, td] = to.split('-').map(Number)
  const fromMs = new Date(fy, fm - 1, fd).getTime()
  const toMs = new Date(ty, tm - 1, td + 1).getTime()
  const icons = channelIcons()
  const items = [
    ...notesFor(from, to),
    ...dueTodos(from, to),
    ...reminders(fromMs, toMs, icons),
    ...posts(fromMs, toMs, icons),
    ...(await jobRuns(fromMs, toMs, icons)),
    ...(await outsideEvents(from, to)),
  ]
  return items.sort((a, b) =>
    a.day !== b.day ? (a.day < b.day ? -1 : 1) : (a.time ?? -1) - (b.time ?? -1),
  )
}

/** A post (or a reminder's post) for the detail view, or null if it's gone. */
export function calendarPost(id: number) {
  const row = stmt(
    `SELECT m.id, m.body, m.created_at, m.author, m.note_id, m.meta, c.name, c.icon, rm.due_at FROM messages m
     JOIN channels c ON c.id = m.channel_id LEFT JOIN reminders rm ON rm.message_id = m.id
     WHERE m.id = ? AND m.hidden_at IS NULL`,
  ).get(id) as { id: number; body: string; created_at: number; author: string; note_id: string | null; meta: string | null; name: string; icon: string | null; due_at: number | null } | undefined
  if (!row) return null
  const replies = stmt('SELECT COUNT(*) FROM messages WHERE thread_id = ? AND hidden_at IS NULL', true).get(row.id) as number
  return {
    id: row.id,
    html: row.body ? renderMarkdown(row.body, { pictures: loadsWeb(row) }) : '',
    channel: row.name,
    icon: row.icon,
    createdAt: row.created_at,
    reminderAt: row.due_at,
    replies,
  }
}
