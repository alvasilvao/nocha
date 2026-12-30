// A to-do's details, kept in its line in the note (the notes stay the truth), in the style of Obsidian Tasks:
//   - [ ] 14:00-15:00 call the dentist 🔔 30m 🔁 every month 📅 2026-12-20 ✅ 2026-12-19
//   📅 day: when it's on the calendar; a time or timeframe before the words, as Obsidian's Day Planner has it
//   🔔 30m / 🔔 1h / 🔔 0m (at its start) / 🔕 (none): its notification; without one, the default in
//     Settings. Only timed to-dos notify (server/todo-alerts.server.ts).
//   🔁 every week: ticking it adds the next one above it (nextTodo), as Obsidian Tasks does
//   ✅ day: when it was ticked (added on ticking, taken off on unticking); ❌ day: when it was cancelled
// Its box says how it is, as Tasks has them: [ ] to do, [/] in progress (still open), [x] done, [-] cancelled (closed).
//   ^k3f9a: a block id (lib/blocks.ts), when the line is quoted somewhere: always kept last
// Tasks reads a line from its end and stops at the first thing it doesn't know, a time or a 🔔: those go before its own
// details, or it would miss the day. The order from before (`call the dentist 📅 2026-12-20 14:00-15:00 🔔 30m`) is still
// read, and always will be; a to-do is written this way when it's edited.
// Shared by the pages and the server.
import { DAY_SHORT, dayLabel, daysBetween, MON, parseDay } from '#/lib/dates'

export type Remind = number | 'off' | null // minutes before its start; 'off' none; null the default

export type TodoStatus = 'open' | 'doing' | 'done' | 'cancelled'
const MARK: Record<TodoStatus, string> = { open: ' ', doing: '/', done: 'x', cancelled: '-' }
export const markOf = (s: TodoStatus) => MARK[s]
export const statusOf = (mark: string): TodoStatus => (mark === '/' ? 'doing' : mark === '-' ? 'cancelled' : mark === ' ' ? 'open' : 'done')
/** Done or cancelled: off To-do. */
export const isClosed = (s: TodoStatus) => s === 'done' || s === 'cancelled'
/** A to-do's line: its start up to `[`, the mark, `]` and the space, its words with their details. Any other mark ([?], [!]) is text. */
export const TODO_LINE = /^(\s*(?:[-*+]|\d+[.)])\s+\[)([ xX/-])(\](?:\s+|$))(.*)$/
/** How the to-do on a line is; open when it isn't one. */
export const lineStatus = (line: string) => statusOf(TODO_LINE.exec(line)?.[2] ?? ' ')

export type TodoFields = {
  text: string // its words (markdown), without the fields
  day: string | null // YYYY-MM-DD
  start: number | null // minutes from midnight; only with a day
  end: number | null // minutes from midnight (≤ 24*60); only with a start
  remind: Remind
  doneOn: string | null // YYYY-MM-DD
  cancelledOn?: string | null // YYYY-MM-DD
  block?: string | null // its block id (lib/blocks.ts), written last
  repeat?: string | null // its 🔁 rule, as written ('every week')
}

const TIME = String.raw`(\d{1,2}):(\d{2})(?:\s*[-–]\s*(\d{1,2}):(\d{2}))?`
const DAY_TIME = new RegExp(String.raw`📅\s*(\d{4}-\d{2}-\d{2})(?:\s+${TIME}(?![\d:]))?`, 'u')
const LEADING_TIME = new RegExp(String.raw`^\s*${TIME}\s+`, 'u')
const REMIND = /🔔\s*(\d{1,4})\s*(m|min|h)\b|🔕/u
const DONE_ON = /✅\s*(\d{4}-\d{2}-\d{2})/u
const CANCELLED_ON = /❌\s*(\d{4}-\d{2}-\d{2})/u
// The characters Obsidian Tasks has in a rule: it ends at the next detail's emoji.
const REPEAT = /🔁\s*([A-Za-z0-9,! ]*[A-Za-z0-9!])/u

/** Times as minutes, if they make sense: a start in the day, an end after it (up to 24:00). */
function times(h1?: string, m1?: string, h2?: string, m2?: string): { start: number; end: number | null } | null {
  if (h1 === undefined) return null
  const start = Number(h1) * 60 + Number(m1)
  const end = h2 === undefined ? null : Number(h2) * 60 + Number(m2)
  if (Number(m1) > 59 || start >= 24 * 60) return null
  if (end !== null && (Number(m2) > 59 || end <= start || end > 24 * 60)) return null
  return { start, end }
}

/** How much of a 📅 match is the date alone (`📅 2026-12-20`). */
const dateLength = (d: RegExpExecArray) => d[0].indexOf(d[1]) + d[1].length

const tidy = (s: string) => s.replace(/\s{2,}/g, ' ').trim()
const BLOCK = /(?:^|\s)\^([A-Za-z0-9-]+)\s*$/

/** A to-do's text (after its checkbox) as its words and details. */
export function parseTodo(line: string): TodoFields {
  const b = BLOCK.exec(line)
  let text = b ? line.slice(0, b.index) : line
  let day: string | null = null
  let at: { start: number; end: number | null } | null = null
  let remind: Remind = null
  let doneOn: string | null = null
  let repeat: string | null = null
  const again = REPEAT.exec(text)
  if (again) {
    repeat = again[1]
    text = text.replace(again[0], '')
  }

  const d = DAY_TIME.exec(text)
  if (d) {
    day = d[1]
    at = times(d[2], d[3], d[4], d[5])
    // A time that doesn't make sense stays in the words.
    text = text.replace(d[0], at ? '' : d[0].slice(dateLength(d)))
    if (!at) {
      const lead = LEADING_TIME.exec(text)
      const old = lead && times(lead[1], lead[2], lead[3], lead[4])
      if (old) {
        at = old
        text = text.slice(lead![0].length)
      }
    }
  }
  const r = REMIND.exec(text)
  if (r) {
    remind = r[0] === '🔕' ? 'off' : Number(r[1]) * (r[2] === 'h' ? 60 : 1)
    text = text.replace(r[0], '')
  }
  const done = DONE_ON.exec(text)
  if (done) {
    doneOn = done[1]
    text = text.replace(done[0], '')
  }
  const cancelled = CANCELLED_ON.exec(text)
  if (cancelled) text = text.replace(cancelled[0], '')
  return { text: tidy(text), day, start: at?.start ?? null, end: at?.end ?? null, remind, doneOn, ...(repeat ? { repeat } : {}), ...(cancelled ? { cancelledOn: cancelled[1] } : {}), ...(b ? { block: b[1] } : {}) }
}

/** Minutes sent by a page: a whole number from 0 to `max`, else null. */
export const minutesIn = (v: unknown, max: number) => {
  const n = Number(v)
  return Number.isInteger(n) && n >= 0 && n <= max ? n : null
}

export const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`

/** `🔔 30m`, `🔔 1h`, `🔕`. */
const remindToken = (r: number | 'off') => (r === 'off' ? '🔕' : r >= 60 && r % 60 === 0 ? `🔔 ${r / 60}h` : `🔔 ${r}m`)

/** Tasks' other details, which stay in the words: priority, scheduled, start, created, cancelled, id, depends on, on completion. */
const TASKS_OWN = /(?:^|\s)(?=[🔺⏫🔼🔽⏬⏳🛫➕❌🆔⛔🏁])/u

/** The text after a to-do's checkbox: its time, its words, then its details, those Tasks knows last. */
export function formatTodo(f: TodoFields) {
  const words = tidy(f.text)
  const parts: string[] = []
  if (f.day && f.start !== null) {
    parts.push(`${hhmm(f.start)}${f.end !== null ? `-${hhmm(f.end)}` : ''}`)
    const own = f.remind === null ? -1 : words.search(TASKS_OWN)
    if (f.remind === null) parts.push(words)
    else if (own < 0) parts.push(words, remindToken(f.remind))
    else parts.push(words.slice(0, own), remindToken(f.remind), words.slice(own).trim())
  } else parts.push(words)
  if (f.repeat) parts.push(`🔁 ${f.repeat}`)
  if (f.day) parts.push(`📅 ${f.day}`)
  if (f.cancelledOn) parts.push(`❌ ${f.cancelledOn}`)
  if (f.doneOn) parts.push(`✅ ${f.doneOn}`)
  if (f.block) parts.push(`^${f.block}`)
  return parts.filter(Boolean).join(' ')
}

/** What's picked for a new to-do beside its words (components/TodoAdd.tsx); null: not picked. */
export type NewTodoPicks = { day: string | null; start: number | null; repeat: string | null }

/** A new to-do as typed, with what's picked for it. Its day is today unless it says another; a time typed first is its time. */
export function newTodo(typed: string, picks: NewTodoPicks, today: string): TodoFields {
  const own = parseTodo(typed)
  const f = own.day ? own : parseTodo(`${typed} 📅 ${today}`)
  const moved = picks.start !== null && picks.start !== f.start
  return { ...f, day: picks.day ?? f.day, start: picks.start ?? f.start, end: moved ? null : f.end, repeat: picks.repeat ?? f.repeat ?? null }
}

/**
 * Its text, after the checkbox. For today with no time or repeat it's the words alone: the daily note it goes in
 * says the day. A picked time ends after `length` minutes, as new to-dos on Calendar do.
 */
export function newTodoText(typed: string, picks: NewTodoPicks, today: string, length: number) {
  const f = newTodo(typed, picks, today)
  if (f.day === today && f.start === null && !f.repeat) return tidy(typed)
  return formatTodo({ ...f, end: f.end ?? (picks.start !== null ? Math.min(picks.start + length, 24 * 60) : null) })
}

/** Ticked on `day` (adds ✅ day if it has none) or unticked (null: takes it off), the rest as it is. Either way it's not cancelled. */
export const markDoneOn = (text: string, day: string | null) => dated(CANCELLED_ON.test(text) ? dated(text, CANCELLED_ON, '❌', null) : text, DONE_ON, '✅', day)

/** The text of one that goes from a status to another on `day`: with the date that goes with it, if any. */
export function withStatus(text: string, was: TodoStatus, now: TodoStatus, day: string) {
  if (was === now) return text
  const open = markDoneOn(text, null)
  return now === 'done' ? markDoneOn(open, day) : now === 'cancelled' ? dated(open, CANCELLED_ON, '❌', day) : open
}

function dated(text: string, on: RegExp, sign: string, day: string | null) {
  // A block id stays last.
  const b = BLOCK.exec(text)
  const words = b ? text.slice(0, b.index) : text
  const tail = b ? ` ^${b[1]}` : ''
  if (day === null) return tidy(words.replace(on, '')) + tail
  return on.test(words) ? text : `${words.trimEnd()} ${sign} ${day}${tail}`
}

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const RULE = new RegExp(String.raw`^every (?:(?:([1-9]\d{0,2}) )?(?:(day|week)s?|(month|year)s?(?: on the ([1-9]|[12]\d|3[01])(?:st|nd|rd|th))?)|(weekday)|(${WEEKDAYS.join('|')}))( when done)?$`, 'i')

const ordinal = (d: number) => `${d}${d % 10 === 1 && d !== 11 ? 'st' : d % 10 === 2 && d !== 12 ? 'nd' : d % 10 === 3 && d !== 13 ? 'rd' : 'th'}`

/** The day after `from` a rule comes round. A month's 31st is its last day in a shorter one. */
function after(m: RegExpExecArray, from: string) {
  const [y, mo, d] = from.split('-').map(Number)
  const date = new Date(y, mo - 1, d)
  const [, count, short, long, on, weekday, named] = m
  const n = Number(count ?? 1)
  if (weekday) do date.setDate(date.getDate() + 1)
  while (date.getDay() === 0 || date.getDay() === 6)
  else if (named) do date.setDate(date.getDate() + 1)
  while (date.getDay() !== WEEKDAYS.indexOf(named.toLowerCase()))
  else if (short) date.setDate(date.getDate() + n * (short.toLowerCase() === 'week' ? 7 : 1))
  else {
    const months = n * (long.toLowerCase() === 'year' ? 12 : 1)
    const last = new Date(y, mo - 1 + months + 1, 0).getDate()
    date.setFullYear(y, mo - 1 + months, Math.min(Number(on ?? d), last))
  }
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

/**
 * The text of a repeating to-do's next one, when it's ticked on `doneDay`: counted from its 📅 day,
 * or from that day without one or with "when done". Null when it doesn't repeat.
 */
export function nextTodo(text: string, doneDay: string): string | null {
  const f = parseTodo(text)
  const m = f.repeat ? RULE.exec(f.repeat) : null
  if (!m) return null
  const whenDone = m[7]
  const from = whenDone || !f.day ? doneDay : f.day
  const day = after(m, from)
  // The 31st came out as the 28th: the rule keeps the day it's for, or it would stay the 28th from then on.
  const was = Number(from.slice(8))
  const repeat = m[3] && !m[4] && !whenDone && Number(day.slice(8)) < was ? `${f.repeat} on the ${ordinal(was)}` : f.repeat
  return formatTodo({ ...f, repeat, day, doneOn: null, cancelledOn: null, block: null })
}

/** The rules the editor offers. */
export const REPEAT_CHOICES = ['every day', 'every weekday', 'every week', 'every 2 weeks', 'every month', 'every year'] as const

/** How a lead time reads: "At start", "10 min", "1 h". */
export const remindLabel = (r: number | 'off') =>
  r === 'off' ? 'None' : r === 0 ? 'At start' : r >= 60 && r % 60 === 0 ? `${r / 60} h` : `${r} min`

/** The lead times offered (Settings and a to-do's own). */
export const REMIND_CHOICES = [0, 5, 10, 15, 30, 60] as const

/** Where the details are in a to-do's text, for drawing them as chips: [from, to) offsets and what. */
type FieldRange = { from: number; to: number; kind: 'when' | 'remind' | 'done' | 'cancelled' | 'time' | 'repeat' }
export function fieldRanges(text: string): FieldRange[] {
  const out: FieldRange[] = []
  const again = REPEAT.exec(text)
  if (again) out.push({ from: again.index, to: again.index + again[0].length, kind: 'repeat' })
  const d = DAY_TIME.exec(text)
  if (d) {
    const ok = times(d[2], d[3], d[4], d[5])
    const len = ok ? d[0].length : dateLength(d)
    out.push({ from: d.index, to: d.index + len, kind: 'when' })
    if (!ok) {
      const lead = LEADING_TIME.exec(text)
      if (lead && times(lead[1], lead[2], lead[3], lead[4])) {
        const from = lead[0].length - lead[0].trimStart().length
        out.push({ from, to: from + lead[0].trim().length, kind: 'time' })
      }
    }
  }
  const r = REMIND.exec(text)
  if (r) out.push({ from: r.index, to: r.index + r[0].length, kind: 'remind' })
  const done = DONE_ON.exec(text)
  if (done) out.push({ from: done.index, to: done.index + done[0].length, kind: 'done' })
  const cancelled = CANCELLED_ON.exec(text)
  if (cancelled) out.push({ from: cancelled.index, to: cancelled.index + cancelled[0].length, kind: 'cancelled' })
  return out.sort((a, b) => a.from - b.from)
}

// ── Showing them ─────────────────────────────────────────────────────────────────────────

/** The To-do page's sections for dated to-dos, in the order shown. */
export const DEADLINES = ['Overdue', 'Today', 'Tomorrow', 'This week', 'Next week', 'Later'] as const

/** The section a 📅 day belongs to, as of `today`. Weeks start on Monday, as on the calendar. */
export function deadlineOf(day: string, today: string): (typeof DEADLINES)[number] {
  const n = daysBetween(today, day)
  if (n < 0) return 'Overdue'
  if (n === 0) return 'Today'
  if (n === 1) return 'Tomorrow'
  const toSunday = (7 - parseDay(today).getDay()) % 7
  return n <= toSunday ? 'This week' : n <= toSunday + 7 ? 'Next week' : 'Later'
}

/** Which days a section has, beside its name: "Mon 28 Dec", "Wed 30 Dec – Sun 3 Jan". None for Overdue and Later. */
export function deadlineDates(title: (typeof DEADLINES)[number], today: string): string | undefined {
  const t = parseDay(today)
  const on = (n: number) => {
    const d = new Date(t.getFullYear(), t.getMonth(), t.getDate() + n)
    return `${DAY_SHORT[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]}`
  }
  const toSunday = (7 - t.getDay()) % 7
  // Tomorrow has its own section, so the week's (or, on a Sunday, the next one's) starts after it.
  const span = (from: number, to: number) => (from === to ? on(from) : `${on(from)} – ${on(to)}`)
  if (title === 'Today') return on(0)
  if (title === 'Tomorrow') return on(1)
  if (title === 'This week') return toSunday >= 2 ? span(2, toSunday) : undefined
  if (title === 'Next week') return span(Math.max(2, toSunday + 1), toSunday + 7)
  return undefined
}

/** The To-do page's order: Overdue and Today, then the to-dos without a date, not even a daily note's (else they get lost at the end), then the days to come. */
export function orderSections<T extends { title: string }>(deadlines: T[], undated: T[]): T[] {
  const now = (g: T) => g.title === 'Overdue' || g.title === 'Today'
  return [...deadlines.filter(now), ...undated, ...deadlines.filter((g) => !now(g))]
}

/** "Today 14:00–15:00", "Fri 2 Jan": a to-do's day and time, for a chip. Null without a day. */
export function whenLabel(f: Pick<TodoFields, 'day' | 'start' | 'end'>, today: string) {
  if (!f.day) return null
  const time = f.start === null ? '' : ` ${hhmm(f.start)}${f.end !== null ? `–${hhmm(f.end)}` : ''}`
  return dayLabel(f.day, today) + time
}

/** A to-do's details as they're shown, in the editor (live-preview.ts) and in rendered text (markdown.server.ts): where each is in its text, and its words ('': not shown, the time before the words, which its day's chip has). `late`: open past its day. */
export function todoChips(text: string, today: string, done: boolean) {
  const f = parseTodo(text)
  return fieldRanges(text).flatMap(({ from, to, kind }) => {
    if (kind === 'time') return [{ from, to: to + 1, label: '', look: '' }] // and the space after it
    const label =
      kind === 'repeat' ? `🔁 ${f.repeat}` : kind === 'when' ? `📅 ${whenLabel(f, today)}` : kind === 'remind' ? remindChip(f.remind ?? 'off') : kind === 'cancelled' ? `✕ ${dayLabel(f.cancelledOn!, today)}` : `✓ ${dayLabel(f.doneOn!, today)}`
    return [{ from, to, label, look: `todo-chip todo-chip-${kind}${kind === 'when' && !done && f.day && f.day < today ? ' todo-chip-late' : ''}` }]
  })
}

/** "🔔 30 min", "🔕": a to-do's own notification, for a chip. */
export const remindChip = (r: number | 'off') => (r === 'off' ? '🔕' : `🔔 ${r === 0 ? 'at start' : remindLabel(r)}`)
