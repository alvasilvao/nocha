// What a daily note is called: a day to its name and back, in moment.js's formats, as Obsidian's Daily notes plugin has
// them ('YYYY-MM-DD', 'DD-MM-YYYY', 'dddd, MMMM Do YYYY'). Runs in the page and on the server; the scripts' lib/daily.py
// does the same (tests/date-formats.json checks both). Which format can be used, and where the notes are, is decided there and in lib/nocha_home.py (daily_setup).
import { escapeRe } from '#/lib/escape-re'
import { DAY_NAMES, MONTHS, isDay, pad, ymd } from '#/lib/dates'

const ISO = 'YYYY-MM-DD'

/** ISO week: the week (Mon–Sun) holding the year's first Thursday is week 1. */
export function isoWeek(d: Date) {
  const t = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  t.setDate(t.getDate() + 3 - ((t.getDay() + 6) % 7)) // Thursday of this week
  const year = t.getFullYear()
  const jan4 = new Date(year, 0, 4)
  // Round: days between can be off by an hour across a DST change.
  const days = Math.round((t.getTime() - jan4.getTime()) / 86_400_000)
  const week = 1 + Math.round((days - 3 + ((jan4.getDay() + 6) % 7)) / 7)
  return { year, week }
}

const TOKEN = /\[([^\]]*)\]|YYYY|GGGG|gggg|YY|MMMM|MMM|MM|M|DD|Do|D|dddd|ddd|dd|WW|ww|W|w|HH|H|mm|ss/g
const ordinal = (n: number) => n + (n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th')

/** The subset of moment.js formats Obsidian users put in templates and folder settings. */
export function formatDate(d: Date, fmt: string) {
  return fmt.replace(TOKEN, (tok, lit) => {
    if (lit !== undefined) return lit
    const { year, week } = isoWeek(d)
    switch (tok) {
      case 'YYYY': return String(d.getFullYear())
      case 'GGGG': case 'gggg': return String(year)
      case 'YY': return pad(d.getFullYear() % 100)
      case 'MMMM': return MONTHS[d.getMonth()]
      case 'MMM': return MONTHS[d.getMonth()].slice(0, 3)
      case 'MM': return pad(d.getMonth() + 1)
      case 'M': return String(d.getMonth() + 1)
      case 'DD': return pad(d.getDate())
      case 'Do': return ordinal(d.getDate())
      case 'D': return String(d.getDate())
      case 'dddd': return DAY_NAMES[d.getDay()]
      case 'ddd': return DAY_NAMES[d.getDay()].slice(0, 3)
      case 'dd': return DAY_NAMES[d.getDay()].slice(0, 2)
      case 'WW': case 'ww': return pad(week)
      case 'W': case 'w': return String(week)
      case 'HH': return pad(d.getHours())
      case 'H': return String(d.getHours())
      case 'mm': return pad(d.getMinutes())
      case 'ss': return pad(d.getSeconds())
    }
    return tok
  })
}

// ── A name back to its day ───────────────────────────────────────────────────────────────

const SHORT = (names: string[], n: number) => names.map((s) => s.slice(0, n)).join('|')
const PART: Record<string, string> = {
  YYYY: '\\d{4}', GGGG: '\\d{4}', YY: '\\d{2}', MMMM: MONTHS.join('|'), MMM: SHORT(MONTHS, 3), MM: '\\d{2}', M: '\\d{1,2}',
  DD: '\\d{2}', Do: '\\d{1,2}(?:st|nd|rd|th)', D: '\\d{1,2}', dddd: DAY_NAMES.join('|'), ddd: SHORT(DAY_NAMES, 3), dd: SHORT(DAY_NAMES, 2),
  WW: '\\d{2}', W: '\\d{1,2}',
}
/** As in a note's address (lib/note-links.ts noteSlug). */
const slug = (s: string) => s.toLowerCase().trim().replace(/\s+/g, '-')

type Reader = { pattern: RegExp; tokens: string[] }
const readers = new Map<string, Reader>()

function readerOf(fmt: string): Reader {
  let r = readers.get(fmt)
  if (!r) {
    const tokens: string[] = []
    let source = ''
    let at = 0
    // Between the parts, a space may be an address's dash.
    const text = (s: string) => escapeRe(s).replace(/\s+/g, '[\\s-]+')
    for (const m of fmt.matchAll(TOKEN)) {
      source += text(fmt.slice(at, m.index))
      at = m.index + m[0].length
      if (m[1] !== undefined) source += text(m[1])
      else {
        source += `(${PART[m[0]] ?? '(?!)'})`
        tokens.push(m[0])
      }
    }
    r = { pattern: new RegExp(`^${source}${text(fmt.slice(at))}$`, 'i'), tokens }
    readers.set(fmt, r)
  }
  return r
}

/** The day ('2026-12-15') a name in this format says, or null. `address`: the name as its page's address has it. */
export function readName(name: string, fmt: string, address = false): string | null {
  const { pattern, tokens } = readerOf(fmt)
  const m = pattern.exec(name)
  if (!m) return null
  const part = (...names: string[]) => {
    const i = tokens.findIndex((t) => names.includes(t))
    return i < 0 ? '' : m[i + 1]
  }
  const monthName = part('MMMM', 'MMM').slice(0, 3).toLowerCase()
  const month = monthName ? MONTHS.findIndex((n) => n.toLowerCase().startsWith(monthName)) + 1 : Number(part('MM', 'M'))
  const year = Number(part('YYYY')) || 2000 + Number(part('YY'))
  const d = new Date(year, month - 1, parseInt(part('DD', 'Do', 'D'), 10))
  if (Number.isNaN(d.getTime())) return null
  // Written again it must be the same: no 2026-02-31, nor a Friday that was a Thursday.
  const again = formatDate(d, fmt)
  return (address ? slug(again) === slug(name) : again === name) ? ymd(d) : null
}

// ── This vault's ─────────────────────────────────────────────────────────────────────────

// Set once: by the server from its settings (server/notes-index.server.ts), by the page from what the server says (routes/__root.tsx).
let format = ISO
export const setDailyFormat = (fmt: string | undefined) => void (format = fmt ?? ISO)

const lastPart = (path: string) => path.slice(path.lastIndexOf('/') + 1)

/** The name alone says the day: in 'YYYY/MM/YYYY-MM-DD' it does, in 'YYYY/MM/DD' only with its folders. */
const wholeDay = (part: string) => {
  const tokens = part.replace(/\[[^\]]*\]/g, '')
  return /YY/.test(tokens) && /M/.test(tokens) && /D/.test(tokens)
}

/** A day's note's path in their folder ('2026/12/2026-12-15' when the format sorts them). */
export const dailyName = (d: Date) => formatDate(d, format)
/** What that note is called: its {{title}}. */
export const dailyTitle = (d: Date) => lastPart(dailyName(d))

/**
 * The day ('2026-12-15') a note with this name, or id, is named by, or null; `address`: it's its page's address. YYYY-MM-DD
 * counts whatever the format: jobs' posts are named so, and so were the daily notes before Nocha read Obsidian's format.
 */
export function dayNamed(nameOrId: string, address = false): string | null {
  const name = lastPart(nameOrId)
  if (isDay(name)) return readName(name, ISO)
  if (format === ISO) return null
  const deep = format.split('/').length
  const last = lastPart(format)
  return (
    (deep > 1 ? readName(nameOrId.split('/').slice(-deep).join('/'), format, address) : null) ?? (wholeDay(last) ? readName(name, last, address) : null)
  )
}

/**
 * The day a note (its id, or its address) is the daily note of, or null: one in their folder, as the format has it or, in any
 * folder in there, by its name alone. '' is the vault's top: only as the format has it, as a day's name elsewhere is someone
 * else's (a job's post). Not in Threads/, the replies'. The same as day_in in lib/daily.py.
 */
export function dayOfDaily(idOrSlug: string, folder: string): string | null {
  const own = folder ? folder + '/' : ''
  const address = !idOrSlug.startsWith(own)
  if (address && !idOrSlug.startsWith(own.split('/').map(slug).join('/'))) return null
  const path = idOrSlug.slice(own.length)
  if (/^threads\//i.test(path)) return null
  // At the top, an id and an address begin the same.
  const either = (name: string, fmt: string) => (address ? null : readName(name, fmt)) ?? (address || !folder ? readName(name, fmt, true) : null)
  const day = either(path, format)
  if (day) return day
  if (!folder && path.includes('/')) return null
  const name = lastPart(path)
  const last = lastPart(format)
  return (wholeDay(last) ? either(name, last) : null) ?? (isDay(name) ? readName(name, ISO) : null)
}

const MONTH = `(?:${MONTHS.map((m) => `${m}|${m.slice(0, 3)}`).join('|')})`
const PERIOD = new RegExp(
  ['\\d{4}', '\\d{4}[-_. ]*q[1-4]', 'q[1-4][-_. ]*\\d{4}', '\\d{4}[-_. ]*(?:w|week)[-_. ]*\\d{1,2}', '(?:w|week)[-_. ]*\\d{1,2}[-_., ]*\\d{4}',
    '\\d{4}[-_. ]\\d{2}', `\\d{4}[-_. ]+(?:\\d{2}[-_. ]+)?${MONTH}`, `${MONTH}[-_., ]+\\d{4}`].map((p) => `^${p}$`).join('|'),
  'i',
)
/** A week's, month's, quarter's or year's note, as Obsidian's Periodic Notes names them: '2026-W53', '2026-12', '2026-Q4', '2026'. */
export const isPeriod = (nameOrId: string) => PERIOD.test(lastPart(nameOrId))
