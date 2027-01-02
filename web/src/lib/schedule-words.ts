// A job's schedule entries ("07:00", "Mon..Fri 07:00", "Sat,Sun 09:30", "1st 08:00": lib/scheduler.py's forms) as
// days and a time, for the New job screen's picker, and back. Shared by server and client. The same
// cases test both: tests/same-rules.json.

/** A job's times, at most (lib/scheduler.py's MAX_TIMES, which has the last word). */
export const MAX_TIMES = 24

export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const
export type Day = (typeof DAYS)[number]
/** `date`: monthly, on that day of the month (1–28); `days` is then every day. */
export type Slot = { days: Day[]; time: string; date?: number }

export function ordinal(n: number): string {
  const end = n % 100 > 10 && n % 100 < 14 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')
  return `${n}${end}`
}

const FULL: Record<string, Day> = {
  monday: 'Mon', tuesday: 'Tue', wednesday: 'Wed', thursday: 'Thu', friday: 'Fri', saturday: 'Sat', sunday: 'Sun',
}

function day(w: string): Day | null {
  const k = w.trim().toLowerCase()
  const short = DAYS.find((d) => d.toLowerCase() === k.slice(0, 3))
  return (FULL[k] ?? (k.length === 3 ? short : null)) ?? null
}

/** "Mon..Fri 07:00" → { days: [Mon…Fri], time: "07:00" }; null when it isn't one of the forms. */
export function parseEntry(entry: string): Slot | null {
  const m = /^(?:(\S+)\s+)?(\d{1,2}):(\d\d)(?::00)?$/.exec(entry.trim().replace(/\s+/g, ' '))
  if (!m) return null
  const [h, min] = [Number(m[2]), Number(m[3])]
  if (h > 23 || min > 59) return null
  const time = `${String(h).padStart(2, '0')}:${m[3]}`
  if (!m[1]) return { days: [...DAYS], time }
  const monthly = /^(\d{1,2})(?:st|nd|rd|th)$/i.exec(m[1])
  if (monthly) {
    const date = Number(monthly[1])
    return date >= 1 && date <= 28 ? { days: [...DAYS], time, date } : null
  }
  const days = new Set<Day>()
  for (const part of m[1].split(',')) {
    const [a, b, more] = part.split('..')
    const from = day(a)
    if (!from || more !== undefined) return null
    if (b === undefined) days.add(from)
    else {
      const to = day(b)
      if (!to) return null
      const i = DAYS.indexOf(from)
      const j = DAYS.indexOf(to)
      for (let k = i; ; k = (k + 1) % 7) {
        days.add(DAYS[k])
        if (k === j) break
      }
    }
  }
  return { days: DAYS.filter((d) => days.has(d)), time }
}

/** Days and a time → an entry: every day "07:00", a run of days "Mon..Fri 07:00", else "Mon,Thu 07:00". */
export function formatEntry(s: Slot): string {
  if (s.date) return `${ordinal(s.date)} ${s.time}`
  const on = DAYS.filter((d) => s.days.includes(d))
  if (on.length === 7) return s.time
  const idx = on.map((d) => DAYS.indexOf(d))
  const run = idx.length >= 3 && idx.every((v, i) => i === 0 || v === idx[i - 1] + 1)
  return `${run ? `${on[0]}..${on[on.length - 1]}` : on.join(',')} ${s.time}`
}

/** An entry in words: "every day at 07:00", "Mon–Fri at 07:00", "Sat, Sun at 09:30". */
export function entryWords(entry: string): string {
  const s = parseEntry(entry)
  if (!s) return entry
  if (s.date) return `monthly on the ${ordinal(s.date)} at ${s.time}`
  const e = formatEntry(s)
  const days = e === s.time ? 'every day' : e.split(' ')[0].replace('..', '–').replace(/,/g, ', ')
  return `${days} at ${s.time}`
}

/** A job's times in words, with the place they're in when it has its own: "every day at 07:00 (Rome time)". */
export const timesWords = (times: string[], timezone = '') => times.map(entryWords).join(' · ') + (timezone ? ` (${timezone.split('/').at(-1)!.replaceAll('_', ' ')} time)` : '')
