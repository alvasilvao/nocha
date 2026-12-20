// Dates as Nocha writes them, in local time, on the server or in the page.

/** Two digits: 7 → '07'. */
export const pad = (n: number, width = 2) => String(n).padStart(width, '0')

/** '2026-12-15' */
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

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

/** The ISO week number: weeks start on Monday, and week 1 holds the year's first Thursday. */
export function weekOf(d: Date) {
  const thu = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7) + 3)
  const jan1 = new Date(thu.getFullYear(), 0, 1)
  return 1 + Math.floor(Math.round((thu.getTime() - jan1.getTime()) / 86_400_000) / 7)
}

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** "in 5h 12m", "3m ago". */
export function fromNow(t: number, now: number) {
  const s = Math.round((t - now) / 1000)
  const a = Math.abs(s)
  const txt =
    a < 60 ? `${a}s` : a < 3600 ? `${Math.round(a / 60)}m` : a < 86400 ? `${Math.floor(a / 3600)}h ${Math.round((a % 3600) / 60)}m` : `${Math.round(a / 86400)}d`
  return s >= 0 ? `in ${txt}` : `${txt} ago`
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
