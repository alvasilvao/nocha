// The calendar page’s views, dates and what’s remembered on this device (routes/calendar.{-$view}.{-$date}.tsx).
import type { CalItem, CalKind } from '#/functions/calendar'
import { pad } from '#/lib/dates'
import { isNarrow } from '#/lib/viewport'

export type View = 'day' | '3day' | '4day' | 'week' | 'month' | 'agenda'

export const VIEWS: { id: View; label: string; key: string }[] = [
  { id: 'day', label: 'Day', key: 'D' },
  { id: '3day', label: '3 days', key: '' },
  { id: '4day', label: '4 days', key: 'X' },
  { id: 'week', label: 'Week', key: 'W' },
  { id: 'month', label: 'Month', key: 'M' },
  { id: 'agenda', label: 'Agenda', key: 'A' },
]
export const isView = (v: unknown): v is View => VIEWS.some((x) => x.id === v)
export const AGENDA_DAYS = 30

// ── Dates ───────────────────────────────────────────────────────────────────────────────

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
export const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export const MON = MONTHS.map((m) => m.slice(0, 3))

export function parseDay(s: string) {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}

/** 'Thursday 24 December' */
export const longDay = (day: string) => {
  const d = parseDay(day)
  return `${DAY_NAMES[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`
}
export const monthOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
export const mondayOf = (d: Date) => addDays(d, -((d.getDay() + 6) % 7))

/** The days a view shows around `anchor`: a month is the six weeks (Monday first) that hold it. */
export function rangeOf(view: View, anchor: Date): { from: Date; days: number } {
  switch (view) {
    case 'day':
      return { from: anchor, days: 1 }
    case '3day':
      return { from: anchor, days: 3 }
    case '4day':
      return { from: anchor, days: 4 }
    case 'week':
      return { from: mondayOf(anchor), days: 7 }
    case 'month':
      return { from: mondayOf(new Date(anchor.getFullYear(), anchor.getMonth(), 1)), days: 42 }
    case 'agenda':
      return { from: anchor, days: AGENDA_DAYS }
  }
}

/** The anchor one step back or on (‹ ›): a day, 3 or 4 days, a week, a month, the agenda's span. */
export function stepOf(view: View, anchor: Date, dir: 1 | -1) {
  if (view === 'month') return new Date(anchor.getFullYear(), anchor.getMonth() + dir, 1)
  const n = { day: 1, '3day': 3, '4day': 4, week: 7, agenda: AGENDA_DAYS }[view]
  return addDays(anchor, n * dir)
}

/** The header's title: "December 2026", "Dec – Jan 2027"; `short` for the phone: "Dec 2026", "Dec – Jan". */
export function titleOf(view: View, from: Date, days: number, anchor: Date, short = false) {
  const to = addDays(from, days - 1)
  if (short) {
    const a = view === 'month' ? anchor : from
    if (view === 'agenda') return `From ${from.getDate()} ${MON[from.getMonth()]}`
    return view === 'month' || from.getMonth() === to.getMonth()
      ? `${MON[a.getMonth()]} ${a.getFullYear()}`
      : `${MON[from.getMonth()]} – ${MON[to.getMonth()]}`
  }
  if (view === 'month') return `${MONTHS[anchor.getMonth()]} ${anchor.getFullYear()}`
  if (view === 'agenda') return `${from.getDate()} ${MON[from.getMonth()]} – ${to.getDate()} ${MON[to.getMonth()]}`
  if (from.getMonth() === to.getMonth()) return `${MONTHS[from.getMonth()]} ${from.getFullYear()}`
  return from.getFullYear() === to.getFullYear()
    ? `${MON[from.getMonth()]} – ${MON[to.getMonth()]} ${to.getFullYear()}`
    : `${MON[from.getMonth()]} ${from.getFullYear()} – ${MON[to.getMonth()]} ${to.getFullYear()}`
}

/** Pinch out (in, fewer days): the month, a week, 3 days, a day. 4 days and the agenda step to the nearest. */
const ZOOM: View[] = ['month', 'week', '3day', 'day']
export function zoomOf(view: View, dir: 'in' | 'out'): View | null {
  const at = view === '4day' ? 1.5 : view === 'agenda' ? 1 : ZOOM.indexOf(view)
  return ZOOM[dir === 'in' ? Math.floor(at) + 1 : Math.ceil(at) - 1] ?? null
}

// ── What's shown (remembered on this device) ────────────────────────────────────────────

export const KINDS: { kind: CalKind; label: string; dot: string }[] = [
  { kind: 'note', label: 'Daily notes', dot: 'bg-muted-foreground/50' },
  { kind: 'todo', label: 'To-dos due', dot: 'bg-emerald-500' },
  { kind: 'reminder', label: 'Reminders', dot: 'bg-amber-500' },
  { kind: 'post', label: 'Bot posts', dot: 'bg-sky-500' },
  { kind: 'job', label: 'Scheduled runs', dot: 'bg-violet-500' },
  { kind: 'event', label: 'Events', dot: 'bg-indigo-500' },
]
export const DOT = Object.fromEntries(KINDS.map((k) => [k.kind, k.dot])) as Record<CalKind, string>

const PREFS_KEY = 'nocha.calendar'
/** A new to-do's length in the hours (minutes), as Google's default event duration. */
export const LENGTHS = [15, 20, 30, 45, 60] as const
export const DEFAULT_LENGTH = 20
type Prefs = { view: View; hidden: CalKind[]; hiddenCalendars: string[]; length: number }

/** The view when none was chosen on this device: a week is too narrow to read on a phone. */
const defaultView = (): View => (isNarrow() ? '3day' : 'week')

export function readPrefs(): Prefs {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}')
    return {
      view: isView(p.view) ? p.view : defaultView(),
      hidden: Array.isArray(p.hidden) ? p.hidden : [],
      hiddenCalendars: Array.isArray(p.hiddenCalendars) ? p.hiddenCalendars : [],
      length: LENGTHS.includes(p.length) ? p.length : DEFAULT_LENGTH,
    }
  } catch {
    return { view: defaultView(), hidden: [], hiddenCalendars: [], length: DEFAULT_LENGTH }
  }
}
export const writePrefs = (p: Partial<Prefs>) => {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ ...readPrefs(), ...p }))
  } catch {}
}

export const dayLabel = (day: string, today: string) => {
  const diff = Math.round((parseDay(day).getTime() - parseDay(today).getTime()) / 86_400_000)
  return diff === 0 ? 'Today' : diff === 1 ? 'Tomorrow' : diff === -1 ? 'Yesterday' : null
}

export const HOUR_PX = 56
/** Things at a time have no end: each takes this long on the grid. */
export const SLOT_MIN = 20

/** An event in its calendar's colour: a tint behind, the colour itself at its edge and its dot. */
export const eventStyle = (item: CalItem) =>
  item.kind === 'event' && item.color ? { backgroundColor: `${item.color}33`, borderColor: item.color } : undefined

/** A week's days, as "14 – 20 Dec" or "28 Dec – 3 Jan". */
export function weekSpan(d: Date) {
  const a = mondayOf(d)
  const b = addDays(a, 6)
  return a.getMonth() === b.getMonth()
    ? `${a.getDate()} – ${b.getDate()} ${MON[b.getMonth()]}`
    : `${a.getDate()} ${MON[a.getMonth()]} – ${b.getDate()} ${MON[b.getMonth()]}`
}
export const hhmm = (min: number) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`

/** A to-do's key on the grid: its note and line. */
export const keyOf = (item: CalItem) => (item.ref ? `${item.ref.noteId}:${item.ref.line}` : '')

export const toMin = (v: string) => {
  const m = /^(\d{2}):(\d{2})$/.exec(v)
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}
