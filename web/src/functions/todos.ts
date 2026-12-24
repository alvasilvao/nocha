// Server functions for To-do: checkboxes in the notes (server/todos.server.ts). Bodies run on the server only.
import { createServerFn } from '@tanstack/react-start'
import { db } from '#/server/db.server'
import { preview } from '#/server/markdown.server'
import { notify } from '#/server/bus.server'
import { formatDate } from '#/server/periodic.server'
import { keyFrom, once } from '#/server/once.server'
import {
  addTodo,
  allTodos,
  messageTodoLine,
  openTodosFor,
  removeLines,
  rewriteTodo,
  setTodoDone as setDone,
  todoHtml,
} from '#/server/todos.server'
import type { TodoLine } from '#/server/todos.server'
import { noteSlug } from '#/lib/note-links'
import { DEADLINES, deadlineOf, formatTodo, orderSections, parseTodo } from '#/lib/todo-fields'
import { ymd } from '#/lib/dates'
import type { Remind, TodoFields } from '#/lib/todo-fields'
import { sourceOf } from '#/server/calendar.server'

/** html: its words without the details, which come apart in `fields` (shown as chips). */
export type TodoItem = { noteId: string; line: number; raw: string; html: string; done: boolean; fields?: TodoFields; source?: string }
/** A section of the page: a deadline's (no slug), or a note's to-dos without one. */
type TodoGroup = { id: string; slug?: string; title: string; items: TodoItem[] }

const DAY_MS = 86_400_000
const startOfDay = (t: number) => new Date(t).setHours(0, 0, 0, 0)

/** "Today", "Yesterday", "Saturday 12 December" for a daily note; the note's name otherwise. */
function groupTitle(t: TodoLine) {
  if (!t.day) return t.noteId.slice(t.noteId.lastIndexOf('/') + 1)
  const diff = Math.round((startOfDay(Date.now()) - t.day.getTime()) / DAY_MS)
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Yesterday'
  return formatDate(t.day, diff < 7 ? 'dddd' : 'dddd D MMMM')
}

function toItem(t: TodoLine): TodoItem {
  const fields = parseTodo(t.text)
  return { noteId: t.noteId, line: t.line, raw: t.raw, html: todoHtml(fields.text), done: t.done, fields, source: sourceOf(t.noteId) }
}

/**
 * The To-do page: open to-dos with a 📅 day by deadline (soonest on top), whatever note they're in,
 * and those without one by note, daily notes oldest day first (what's been waiting longest on top),
 * then other notes by name. The ones without a day come after Overdue and Today, before Tomorrow
 * (orderSections). And the latest done ones (from notes edited in the last two weeks), newest note first.
 */
export const TODO_PAGE = 200

export const getTodos = createServerFn({ method: 'GET' })
  .validator((d: unknown) => {
    const n = Number((d as { upto?: unknown } | undefined)?.upto)
    return { upto: Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), 100_000) : TODO_PAGE }
  })
  .handler(async ({ data }) => {
  const todos = allTodos()
  const today = ymd(new Date())
  const dated: TodoItem[] = []
  const notes = new Map<string, TodoGroup & { day: number | null }>()
  for (const t of todos) {
    if (t.done) continue
    const item = toItem(t)
    if (item.fields?.day) {
      dated.push(item)
      continue
    }
    let g = notes.get(t.noteId)
    if (!g) {
      g = { id: t.noteId, slug: noteSlug(t.noteId), title: groupTitle(t), items: [], day: t.day?.getTime() ?? null }
      notes.set(t.noteId, g)
    }
    g.items.push(item)
  }
  // By day, then time (without one: after the timed ones).
  const due = (i: TodoItem) => `${i.fields!.day} ${String(i.fields!.start ?? 9999).padStart(4, '0')}`
  dated.sort((a, b) => due(a).localeCompare(due(b)))
  const deadlines: TodoGroup[] = DEADLINES.map((title) => ({
    id: title,
    title,
    items: dated.filter((i) => deadlineOf(i.fields!.day!, today) === title),
  })).filter((g) => g.items.length)
  const undated = [...notes.values()]
    .sort((a, b) =>
      a.day !== null && b.day !== null ? a.day - b.day : a.day !== null ? -1 : b.day !== null ? 1 : a.title.localeCompare(b.title),
    )
    .map(({ day: _d, ...g }) => g)
  const open = orderSections(deadlines, undated)
  const count = open.reduce((n, g) => n + g.items.length, 0)
  // A big vault has thousands: the first `upto` (whole sections, so none is cut), the rest on asking.
  let shown = 0
  let cut = open.length
  for (let i = 0; i < open.length; i++) {
    if (shown >= data.upto) {
      cut = i
      break
    }
    shown += open[i].items.length
  }
  const since = Date.now() - 14 * DAY_MS
  const done = todos
    .filter((t) => t.done && t.mtime >= since)
    .map((t) => ({ ...toItem(t), from: groupTitle(t), when: t.day?.getTime() ?? t.mtime }))
    // By the day it was ticked (✅), else its note's day.
    .map((t) => (t.fields?.doneOn ? { ...t, when: Date.parse(`${t.fields.doneOn}T23:59:59`) } : t))
    .sort((a, b) => b.when - a.when)
    .slice(0, 50)
    .map(({ when: _w, ...t }) => t)
  return { open: open.slice(0, cut), done, count, left: count - shown }
})

/** A typed to-do: `- [ ] text` at the end of today's note (a later 📅 day's: its note). Returns where (Undo: undoCapture in functions/voice). */
export const addTodoText = createServerFn({ method: 'POST' })
  .validator((d: { text: string; key?: string }) => ({ text: String(d.text).replace(/\s+/g, ' ').trim().slice(0, 2000), key: keyFrom(d.key) }))
  .handler(async ({ data }) => {
    if (!data.text) throw new Error('Nothing to add')
    return once(data.key, () => addTodo(data.text))
  })

/** Ticks a to-do in its note (done: true) or unticks it. `raw` is the line as the page saw it. */
export const setTodoDone = createServerFn({ method: 'POST' })
  .validator((d: { noteId: string; line: number; raw: string; done: boolean; at?: number; key?: string }) => ({
    key: keyFrom(d.key),
    noteId: String(d.noteId),
    line: Number(d.line),
    raw: String(d.raw),
    done: Boolean(d.done),
    // When it was ticked (the outbox's time); not in the future, not more than a month back.
    at: Number.isSafeInteger(d.at) && Number(d.at) <= Date.now() && Date.now() - Number(d.at) < 31 * 86_400_000 ? Number(d.at) : Date.now(),
  }))
  .handler(async ({ data }) => {
    try {
      return await once(data.key, () => ({ ok: true as const, ...setDone(data.noteId, data.line, data.raw, data.done, data.at) }))
    } catch (e) {
      return { ok: false as const, error: e instanceof Error ? e.message : String(e) }
    }
  })

/**
 * A message (or one item in it: the `### n · item` that was pressed) on To-do, as a line in today's
 * note linking back to it; on: false takes its open to-dos off (all of them without `item`).
 * Without `on`, it toggles. Returns whether it's on the list now.
 */
export const setMessageTodo = createServerFn({ method: 'POST' })
  .validator((d: { messageId: number; item?: string | null; on?: boolean }) => ({
    messageId: Number(d.messageId),
    item: d.item ? String(d.item).replace(/\s+/g, ' ').trim().slice(0, 200) : null,
    on: d.on === undefined ? undefined : Boolean(d.on),
  }))
  .handler(async ({ data }) => {
    const m = db
      .prepare(
        'SELECT m.id, m.body, m.note_id, c.id AS channel_id, c.name FROM messages m JOIN channels c ON c.id = m.channel_id WHERE m.id = ?',
      )
      .get(data.messageId) as { id: number; body: string; note_id: string | null; channel_id: string; name: string } | undefined
    if (!m) throw new Error('No such message')
    const text = data.item || preview(m.body) || `Message in #${m.name}`
    const line = messageTodoLine(text, m.name, m.id, m.note_id)
    const all = openTodosFor(m.id)
    // The one for this item: same text before the link (the link may point at an older version).
    const mine = data.item ? all.filter((t) => t.text.startsWith(`${text} ([`)) : all
    const on = data.on ?? !mine.length

    if (on && !mine.length) addTodo(line)
    if (!on) {
      const byNote = new Map<string, string[]>()
      for (const t of mine) byNote.set(t.noteId, [...(byNote.get(t.noteId) ?? []), t.raw])
      for (const [noteId, raws] of byNote) removeLines(noteId, raws)
    }
    notify(m.channel_id)
    return { on }
  })

const DAY = /^\d{4}-\d{2}-\d{2}$/
const minutes = (v: unknown, max: number) => {
  const n = Number(v)
  return Number.isInteger(n) && n >= 0 && n <= max ? n : null
}

/**
 * A to-do changed in its editor (To-do page, Calendar): its words, day, time and notification.
 * `raw` is the line as the page saw it; whether it's ticked (and when) stays as it is. Returns the
 * line as written.
 */
export const editTodo = createServerFn({ method: 'POST' })
  .validator(
    (d: { noteId: string; line: number; raw: string; text: string; day: string | null; start: number | null; end: number | null; remind: Remind; repeat?: string | null }) => {
      const text = String(d.text).replace(/\s+/g, ' ').trim().slice(0, 2000)
      if (!text) throw new Error('It needs some words')
      const day = d.day == null ? null : String(d.day)
      if (day !== null && !DAY.test(day)) throw new Error('Days are YYYY-MM-DD')
      const start = day === null || d.start == null ? null : minutes(d.start, 24 * 60 - 1)
      const end = start === null || d.end == null ? null : minutes(d.end, 24 * 60)
      if ((day !== null && d.start != null && start === null) || (start !== null && d.end != null && end === null))
        throw new Error('Times are minutes in the day')
      if (start !== null && end !== null && end <= start) throw new Error('It ends before it starts')
      const remind: Remind = d.remind === 'off' ? 'off' : d.remind == null ? null : minutes(d.remind, 24 * 60)
      if (d.remind != null && remind === null) throw new Error('A notification is minutes before')
      // Only the characters a rule has, so it can't bring other details or lines with it.
      const repeat = String(d.repeat ?? '').replace(/[^A-Za-z0-9,! ]/g, '').trim().slice(0, 100) || null
      return { noteId: String(d.noteId), line: Number(d.line), raw: String(d.raw), text, day, start, end, remind, repeat }
    },
  )
  .handler(async ({ data }) =>
    rewriteTodo(data.noteId, data.line, data.raw, (old) =>
      formatTodo({ text: data.text, day: data.day, start: data.start, end: data.end, remind: data.remind, repeat: data.repeat, doneOn: parseTodo(old).doneOn }),
    ),
  )
