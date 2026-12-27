// Dates as Nocha writes them, in local time, on the server or in the page.

/** Two digits: 7 → '07'. */
export const pad = (n: number, width = 2) => String(n).padStart(width, '0')

/** '2026-12-15' */
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

/** Whether it's a day written that way (not whether the calendar has it). */
export const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s)

const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTH_NAME = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** '2026-12-27' as 'Sunday 27 December', as the days over posts are written (server/message-view.server.ts). */
export function longDay(day: string) {
  const [y, m, d] = day.split('-').map(Number)
  return `${WEEKDAY[new Date(y, m - 1, d).getDay()]} ${d} ${MONTH_NAME[m - 1]}`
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

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec']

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
  if (diff < 7) return DAY[d.getDay()]
  return `${d.getDate()} ${MONTH[d.getMonth()]}${year && diff > 300 ? ` ${d.getFullYear()}` : ''}`
}

/** "Today 22:00", "Tomorrow 07:00", "Yesterday 02:00", "Sun 13 22:00". */
export function whenAt(t: number, now: number) {
  const d = new Date(t)
  const diff = Math.round((new Date(t).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86_400_000)
  const at = hm(d)
  if (diff === 0) return `Today ${at}`
  if (diff === 1) return `Tomorrow ${at}`
  if (diff === -1) return `Yesterday ${at}`
  return `${DAY[d.getDay()]} ${d.getDate()} ${at}`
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
