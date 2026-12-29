// Dates as Nocha writes them, in local time, on the server or in the page.

/** Two digits: 7 → '07'. */
export const pad = (n: number, width = 2) => String(n).padStart(width, '0')

/** '2026-12-15' */
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

/** Whether it's a day written that way (not whether the calendar has it). */
export const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s)

export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

export const DAY_SHORT = DAY_NAMES.map((d) => d.slice(0, 3))
export const MON = MONTHS.map((m) => m.slice(0, 3))

/** '2026-12-15' as a Date, at its start. */
export function parseDay(day: string) {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d)
}

/** Its year, when that isn't `today`'s: ' 2027'. */
const otherYear = (d: Date, today: Date) => (d.getFullYear() === today.getFullYear() ? '' : ` ${d.getFullYear()}`)

/** '2026-12-27' as 'Sun 27 Dec', and 'Sat 2 Jan 2027' in another year. */
export function shortDay(day: string, today = new Date()) {
  const d = parseDay(day)
  return `${DAY_SHORT[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]}${otherYear(d, today)}`
}

/** Whole days from `today` to `day` (both '2026-12-15'). */
export const daysBetween = (today: string, day: string) => Math.round((parseDay(day).getTime() - parseDay(today).getTime()) / 86_400_000)

/** "Today", "Tomorrow", "Yesterday", or null for any other day. */
export const nearDay = (day: string, today: string) => ({ [-1]: 'Yesterday', 0: 'Today', 1: 'Tomorrow' })[daysBetween(today, day)] ?? null

/** "Today", "Tomorrow", "Yesterday", "Sat" (the coming week), "Fri 2 Jan" (further, or past), "Fri 2 Jan 2027" (another year). */
export function dayLabel(day: string, today: string) {
  const n = daysBetween(today, day)
  return nearDay(day, today) ?? (n > 1 && n < 7 ? DAY_SHORT[parseDay(day).getDay()] : shortDay(day, parseDay(today)))
}

/** '2026-12-27' as 'Sunday 27 December', as the days over posts are written; `year`: with another year's. */
export function longDay(day: string, { year = false } = {}) {
  const d = parseDay(day)
  return `${DAY_NAMES[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}${year ? otherYear(d, new Date()) : ''}`
}

/** '15:32' ('1532' with sep ''). */
export const hm = (d: Date, sep = ':') => `${pad(d.getHours())}${sep}${pad(d.getMinutes())}`

/** A duration as minutes and seconds: '1:05'. */
export const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(s / 60)}:${pad(s % 60)}`
}

/** A day's daily note in their folder (nocha.toml's [folders]; the page gets it as the sidebar's
 * dailyFolder): 'Daily/2026-12-15' (server/periodic.server.ts writes them). */
export const dailyNoteId = (folder: string, d = new Date()) => `${folder}/${ymd(d)}`

/** Something jotted down, as its line in the day's note: '- 15:32 text'. */
export const logLine = (text: string, d: Date) => `- ${hm(d)} ${text.replace(/\s*\n\s*/g, ' ').trim()}`

/** The ISO week number: weeks start on Monday, and week 1 holds the year's first Thursday. */
export function weekOf(d: Date) {
  const thu = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7) + 3)
  const jan1 = new Date(thu.getFullYear(), 0, 1)
  return 1 + Math.floor(Math.round((thu.getTime() - jan1.getTime()) / 86_400_000) / 7)
}


/** "in 5h 12m", "3m ago". */
export function fromNow(t: number, now: number) {
  const s = Math.round((t - now) / 1000)
  const a = Math.abs(s)
  const txt =
    a < 60 ? `${a}s` : a < 3600 ? `${Math.round(a / 60)}m` : a < 86400 ? `${Math.floor(a / 3600)}h ${Math.round((a % 3600) / 60)}m` : `${Math.round(a / 86400)}d`
  return s >= 0 ? `in ${txt}` : `${txt} ago`
}

/** How many days ago, by the calendar: 0 today, 1 yesterday. */
export const daysAgo = (t: number, now = Date.now()) => Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 86_400_000)

/** When something happened, in a list: "15:32" today, "Yesterday", "Mon", "3 Dec"; `year`: "3 Dec 2025" for one from long ago.
 * Written by hand: toLocaleDateString makes a formatter each time, most of a long list's time. */
export function shortWhen(t: number, { year = false } = {}) {
  const diff = daysAgo(t)
  const d = new Date(t)
  if (diff === 0) return hm(d)
  if (diff === 1) return 'Yesterday'
  if (diff < 7) return DAY_SHORT[d.getDay()]
  return `${d.getDate()} ${MON[d.getMonth()]}${year && diff > 300 ? ` ${d.getFullYear()}` : ''}`
}

/** A moment: "Today 22:00", "Tomorrow 07:00", "Sat 09:00" (the coming week), "Fri 2 Jan 09:00". */
export const whenAt = (t: number, now = Date.now()) => `${dayLabel(ymd(new Date(t)), ymd(new Date(now)))} ${hm(new Date(t))}`

/** Any of those inside a sentence: "Reminder set for tomorrow 07:00". */
export const inSentence = (when: string) => when.replace(/^(Today|Tomorrow|Yesterday)/, (w) => w.toLowerCase())

/** "16 Dec", "16 Dec 2025" for another year. */
export function shortDate(t: number) {
  const d = new Date(t)
  return `${d.getDate()} ${MON[d.getMonth()]}${otherYear(d, new Date())}`
}

/**
 * A channel's posts in the order of the days they're about: a note named by its date ('2026-12-19',
 * '2026-12-19 Ride') goes on that day, at its time if it was written that day, else at the day's
 * start (a note made ahead for a to-do, or later by a job). Other posts go by when they were made;
 * the same moment, in the order they came. (Their ids keep the order they came in, for reads.)
 */
export function timelineOrder<T extends { id: number; created_at: number; note_id: string | null }>(rows: T[]): T[] {
  const at = (r: T) => {
    const day = r.note_id?.slice(r.note_id.lastIndexOf('/') + 1).match(/^(\d{4})-(\d{2})-(\d{2})/)
    if (!day) return r.created_at
    const start = new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])).getTime()
    return ymd(new Date(r.created_at)) === ymd(new Date(start)) ? r.created_at : start
  }
  return rows
    .map((r) => ({ r, t: at(r) }))
    .sort((a, b) => a.t - b.t || a.r.id - b.r.id)
    .map(({ r }) => r)
}
