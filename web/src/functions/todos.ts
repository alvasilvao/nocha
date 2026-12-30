// Server functions for To-do: checkboxes in the notes (server/todos.server.ts). Bodies run on the server only.
import { createServerFn } from '@tanstack/react-start'
import { formatDate } from '#/lib/daily-name'
import { keyFrom, once } from '#/server/once.server'
import {
  addMyTodo,
  allTodos,
  dueDayOf,
  fieldsOf,
  noteDayOf,
  rewriteTodo,
  setTodoDone as setDone,
  todoHtml,
} from '#/server/todos.server'
import type { TodoLine } from '#/server/todos.server'
import { putMessageOnTodo } from '#/server/message-actions.server'
import { DEADLINES, deadlineDates, deadlineOf, formatTodo, minutesIn, orderSections, parseTodo } from '#/lib/todo-fields'
import { isDay, ymd } from '#/lib/dates'
import type { Remind, TodoFields, TodoStatus } from '#/lib/todo-fields'
import { sourceOf } from '#/server/calendar.server'

/** html: its words without the details, which come apart in `fields` (shown as chips). noteDay: its daily note's day, which it's for without a 📅. */
export type TodoItem = { noteId: string; line: number; raw: string; html: string; done: boolean; fields?: TodoFields; source?: string; noteDay?: string }
/** A section of the page: a deadline's (dates: which days those are), or No date. */
type TodoGroup = { id: string; title: string; dates?: string; items: TodoItem[] }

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
  return { noteId: t.noteId, line: t.line, raw: t.raw, html: todoHtml(fields.text), done: t.done, fields, source: sourceOf(t.noteId), noteDay: noteDayOf(t) }
}

/**
 * The To-do page: open to-dos by deadline (soonest on top): their 📅 day, or without one the day of
 * the daily note they're in. Those without a date in other notes are one list, No date, by note name. No date comes after Overdue and Today, before Tomorrow
 * (orderSections). And the done ones, latest first: the first `doneUpto`, and whether there are more.
 */
export const TODO_PAGE = 200
export const DONE_PAGE = 50

export const getTodos = createServerFn({ method: 'GET' })
  .validator((d: unknown) => {
    const { upto, doneUpto } = (d ?? {}) as { upto?: unknown; doneUpto?: unknown }
    const size = (v: unknown, page: number) => {
      const n = Math.floor(Number(v))
      return Number.isFinite(n) && n > 0 ? Math.min(n, 100_000) : page
    }
    return { upto: size(upto, TODO_PAGE), doneUpto: size(doneUpto, DONE_PAGE) }
  })
  .handler(async ({ data }) => {
  const todos = allTodos()
  const today = ymd(new Date())
  const dated: { day: string; item: TodoItem }[] = []
  const undated: { t: TodoLine; item: TodoItem }[] = []
  for (const t of todos) {
    if (t.done) continue
    const item = toItem(t)
    const day = dueDayOf(t)
    if (day) {
      dated.push({ day, item })
      continue
    }
    undated.push({ t, item })
  }
  // By day, then time (without one: after the timed ones).
  const due = ({ day, item }: (typeof dated)[number]) => `${day} ${String(item.fields!.start ?? 9999).padStart(4, '0')}`
  dated.sort((a, b) => due(a).localeCompare(due(b)))
  const deadlines: TodoGroup[] = DEADLINES.map((title) => ({
    id: title,
    title,
    dates: deadlineDates(title, today),
    items: dated.filter((d) => deadlineOf(d.day, today) === title).map((d) => d.item),
  })).filter((g) => g.items.length)
  // By note name; a note's own stay in its order.
  undated.sort(({ t: a }, { t: b }) => groupTitle(a).localeCompare(groupTitle(b)) || a.noteId.localeCompare(b.noteId))
  const noDate: TodoGroup[] = undated.length ? [{ id: 'No date', title: 'No date', items: undated.map((u) => u.item) }] : []
  const open = orderSections(deadlines, noDate)
  const count = open.reduce((n, g) => n + g.items.length, 0)
  // A big vault has thousands: the first `upto`, the rest on asking.
  let room = data.upto
  const shown: TodoGroup[] = []
  for (const g of open) {
    if (room <= 0) break
    shown.push({ ...g, items: g.items.slice(0, room) })
    room -= g.items.length
  }
  // By the day it was ticked (✅) or cancelled (❌), else its note's day. Only the shown ones are rendered.
  const ticked = todos
    .filter((t) => t.done)
    .map((t) => {
      const { doneOn: ticked, cancelledOn } = fieldsOf(t)
      const doneOn = ticked ?? cancelledOn
      return { t, when: doneOn ? Date.parse(`${doneOn}T23:59:59`) : (t.day?.getTime() ?? t.mtime) }
    })
    .sort((a, b) => b.when - a.when)
  const done = ticked.slice(0, data.doneUpto).map(({ t }) => ({ ...toItem(t), from: groupTitle(t) }))
  return { open: shown, done, moreDone: ticked.length > done.length, count, left: Math.max(0, count - data.upto) }
})

/** A typed to-do: `- [ ] text` at the end of today's note (a later 📅 day's: its note). Returns where (Undo: undoCapture in functions/voice). */
export const addTodoText = createServerFn({ method: 'POST' })
  .validator((d: { text: string; key?: string }) => ({ text: String(d.text).replace(/\s+/g, ' ').trim().slice(0, 2000), key: keyFrom(d.key) }))
  .handler(async ({ data }) => {
    if (!data.text) throw new Error('Nothing to add')
    return once(data.key, () => addMyTodo(data.text))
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
  .handler(async ({ data }) => ({ on: putMessageOnTodo(data.messageId, data.item, data.on) }))

const STATUSES: TodoStatus[] = ['open', 'doing', 'done', 'cancelled']

/**
 * A to-do changed in its editor (To-do page, Calendar): its words, day, time and notification.
 * `raw` is the line as the page saw it; whether it's ticked (and when) stays as it is, without a `status`. Returns the
 * line as written.
 */
export const editTodo = createServerFn({ method: 'POST' })
  .validator(
    (d: { noteId: string; line: number; raw: string; text: string; day: string | null; start: number | null; end: number | null; remind: Remind; repeat?: string | null; status?: TodoStatus }) => {
      const text = String(d.text).replace(/\s+/g, ' ').trim().slice(0, 2000)
      if (!text) throw new Error('It needs some words')
      const day = d.day == null ? null : String(d.day)
      if (day !== null && !isDay(day)) throw new Error('Days are YYYY-MM-DD')
      const start = day === null || d.start == null ? null : minutesIn(d.start, 24 * 60 - 1)
      const end = start === null || d.end == null ? null : minutesIn(d.end, 24 * 60)
      if ((day !== null && d.start != null && start === null) || (start !== null && d.end != null && end === null))
        throw new Error('Times are minutes in the day')
      if (start !== null && end !== null && end <= start) throw new Error('It ends before it starts')
      const remind: Remind = d.remind === 'off' ? 'off' : d.remind == null ? null : minutesIn(d.remind, 24 * 60)
      if (d.remind != null && remind === null) throw new Error('A notification is minutes before')
      // Only the characters a rule has, so it can't bring other details or lines with it.
      const repeat = String(d.repeat ?? '').replace(/[^A-Za-z0-9,! ]/g, '').trim().slice(0, 100) || null
      return { noteId: String(d.noteId), line: Number(d.line), raw: String(d.raw), text, day, start, end, remind, repeat, status: STATUSES.find((s) => s === d.status) }
    },
  )
  .handler(async ({ data }) =>
    rewriteTodo(data.noteId, data.line, data.raw, (old) =>
      formatTodo({ text: data.text, day: data.day, start: data.start, end: data.end, remind: data.remind, repeat: data.repeat, doneOn: parseTodo(old).doneOn, cancelledOn: parseTodo(old).cancelledOn }),
      data.status,
    ),
  )
