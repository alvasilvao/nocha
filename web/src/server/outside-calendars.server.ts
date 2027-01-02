// Outside calendars (Google's, or any with an iCal address), shown on /calendar read-only. Server only.
// - The addresses are secrets: they're with Nocha's keys (KEYS, not in the space), which jobs' runs can't read and
//   never get (lib/runner.py run_env), and they never go back to the browser.
// - Each one's last good copy is in state/calendars/ (not backed up, not read by runs). It's fetched
//   again when it's older than FRESH_MS and someone looks; what's there shows meanwhile.
// - Events are other people's text: shown as text, never written into notes or given to jobs.
import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import ICAL from 'ical.js'
import { notify } from '#/server/bus.server'
import { fetchCalendarText } from '#/server/link-titles.server'
import { limited } from '#/server/time-limit.server'
import { ROOT } from '#/server/paths.server'
import { setEnv } from '#/server/voice-key.server'
import { ymd } from '#/lib/dates'
import { calendarHref } from '#/lib/calendar-link'
import type { CalItem } from '#/server/calendar.server'

// "SECRET" in the name: left out of runs' environment by that too.
const ENV_NAME = 'NOCHA_CALENDARS_SECRET'
const DIR = () => path.join(ROOT, 'state', 'calendars')
const FRESH_MS = 15 * 60_000
/** Google's colours for calendars, more or less; a new one takes the first not used. */
const COLORS = ['#4f6bed', '#d9534f', '#0f9d8a', '#e08a00', '#8e5bd0', '#c2528b', '#5f8d2e', '#7a7f87']

type Stored = { id: string; name: string; url: string; color: string }
type Fetcher = typeof fetchCalendarText
export type OutsideCalendar = { id: string; name: string; color: string; host: string; readAt: number | null; failed: boolean }

function stored(): Stored[] {
  const raw = process.env[ENV_NAME]
  if (!raw) return []
  try {
    return JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as Stored[]
  } catch {
    console.error(`${ENV_NAME} in Nocha's keys can't be read`)
    return []
  }
}
const save = (list: Stored[]) =>
  setEnv({ [ENV_NAME]: list.length ? Buffer.from(JSON.stringify(list)).toString('base64url') : '' })

const g = globalThis as unknown as {
  __nochaCalendars?: { failed: Map<string, number>; running: Map<string, Promise<void>>; parsed: Map<string, { at: number; events: Parsed | null }> }
}
const state = (g.__nochaCalendars ??= { failed: new Map(), running: new Map(), parsed: new Map() })

/** The files are read again: times without a zone of their own are on Nocha's clock, which changed. */
export const forgetParsed = () => state.parsed.clear()

const file = (id: string) => path.join(DIR(), `${id}.ics`)
const readAt = (id: string) => {
  try {
    return fs.statSync(file(id)).mtimeMs
  } catch {
    return null
  }
}
function keep(id: string, text: string) {
  fs.mkdirSync(DIR(), { recursive: true, mode: 0o700 })
  const tmp = `${file(id)}.${process.pid}.tmp`
  fs.writeFileSync(tmp, text, { mode: 0o600 })
  fs.renameSync(tmp, file(id))
  state.parsed.delete(id)
}

export function listCalendars(): OutsideCalendar[] {
  return stored().map((c) => ({
    id: c.id,
    name: c.name,
    color: c.color,
    host: new URL(c.url).hostname,
    readAt: readAt(c.id),
    failed: state.failed.has(c.id),
  }))
}

// ── Reading an iCal file ─────────────────────────────────────────────────────────────────

// Whoever writes the calendar could hang Nocha: ical.js looks for ever for a time that never comes (every 30 February), and
// times every second are too many. So all it does here is limited, and an event that takes too long is left out.
const PARSE_MS = 5000
const EVENT_MS = 300
const CALENDAR_MS = 3000
/** The most times of one event in what's looked at (every hour for four months is fewer): one with more is left out. */
const MAX_TIMES = 3000

type Parsed = { name: string | null; series: ICAL.Event[]; single: ICAL.Event[]; moved: Set<string>; slow: Set<ICAL.Event> }

/** The events in a file. Throws when it isn't an iCal calendar, or takes too long to read. */
export const parseCalendar = (text: string) => limited(PARSE_MS, () => parse(text))

function parse(text: string): Parsed {
  const root = new ICAL.Component(ICAL.parse(text) as [string, unknown[], unknown[]])
  if (root.name !== 'vcalendar') throw new Error('Not a calendar')
  for (const tz of root.getAllSubcomponents('vtimezone')) ICAL.TimezoneService.register(tz)
  const out: Parsed = { name: (root.getFirstPropertyValue('x-wr-calname') as string | null) || null, series: [], single: [], moved: new Set(), slow: new Set() }
  for (const c of root.getAllSubcomponents('vevent')) {
    if (!c.getFirstProperty('dtstart')) continue
    // exceptions: [] keeps ical.js from searching the whole file for them, for every event.
    const e = new ICAL.Event(c, { exceptions: [], strictExceptions: true })
    // A moved or changed time of a repeating event is an event of its own, and not one of the series'.
    const of = c.getFirstPropertyValue('recurrence-id') as ICAL.Time | null
    if (of) out.moved.add(`${e.uid}|${of.toJSDate().getTime()}`)
    if (!of && e.isRecurring()) out.series.push(e)
    else out.single.push(e)
  }
  return out
}

const value = (e: ICAL.Event, name: string) => String(e.component.getFirstPropertyValue(name) ?? '')

/** Cancelled, or declined by `me` (the calendar's owner). */
function off(e: ICAL.Event, me: string | null) {
  if (value(e, 'status').toUpperCase() === 'CANCELLED') return true
  if (!me) return false
  return e.component
    .getAllProperties('attendee')
    .some((a) => String(a.getFirstValue()).toLowerCase() === `mailto:${me}` && String(a.getParameter('partstat')).toUpperCase() === 'DECLINED')
}

/** Whose calendar a Google address is (…/calendar/ical/<address>/private-…/basic.ics). */
export function ownerOf(url: string) {
  const m = /\/calendar\/ical\/([^/]+)\//.exec(url)
  try {
    const id = m ? decodeURIComponent(m[1]).toLowerCase() : ''
    return id.includes('@') ? id : null
  } catch {
    return null
  }
}

type Occurrence = { e: ICAL.Event; start: ICAL.Time; end: ICAL.Time }

/**
 * Where to start counting a repeating event from, for its times from `ms` on: a time of its own shortly before, not
 * its first, years ago. Only a daily or weekly rule without a count: others have few times, or need them all.
 */
function startNear(e: ICAL.Event, ms: number): ICAL.Time | undefined {
  const rules = e.component.getAllProperties('rrule')
  if (rules.length !== 1 || e.component.getFirstProperty('exrule')) return undefined
  const rule = rules[0].getFirstValue() as ICAL.Recur
  const days = rule.freq === 'DAILY' ? 1 : rule.freq === 'WEEKLY' ? 7 : 0
  if (!days || rule.count) return undefined
  const step = days * Math.max(1, rule.interval)
  // Two steps short: a week's rule can have days before its first one, and clocks change.
  const steps = Math.floor((ms - e.startDate.toJSDate().getTime()) / (step * 86_400_000)) - 2
  if (steps <= 0) return undefined
  const at = e.startDate.clone()
  // Not addDuration: it leaves the day past its month's end (1 + 84 days) until something asks for the date, and the
  // rule counts from it before that.
  at.adjust(steps * step, 0, 0, 0)
  return at
}

/** The times events happen between two moments (ms). */
function occurrences(cal: Parsed, fromMs: number, toMs: number): Occurrence[] {
  const out: Occurrence[] = []
  const add = (e: ICAL.Event, start: ICAL.Time, end: ICAL.Time) => {
    const a = start.toJSDate().getTime()
    const b = end.toJSDate().getTime()
    if (a < toMs && (b > fromMs || a >= fromMs)) out.push({ e, start, end })
  }
  const series = (e: ICAL.Event) => {
    const length = e.duration
    const it = e.iterator(startNear(e, fromMs - Math.max(0, length.toSeconds()) * 1000))
    // Bounded: a rule can't keep the server busy (every minute, for years).
    for (let n = 0, had = out.length; n < 40_000; n++) {
      if (out.length - had > MAX_TIMES) throw new Error('it has too many times')
      const start = it.next() as ICAL.Time | null
      if (!start || start.toJSDate().getTime() >= toMs) break
      if (cal.moved.has(`${e.uid}|${start.toJSDate().getTime()}`)) continue
      const end = start.clone()
      end.addDuration(length)
      add(e, start, end)
    }
  }
  const until = Date.now() + CALENDAR_MS
  /** One event's times, or none when they take too long: then not looked for again until the calendar is read anew. */
  const one = (e: ICAL.Event, times: () => void) => {
    if (cal.slow.has(e) || Date.now() > until) return
    const had = out.length
    try {
      limited(EVENT_MS, times)
    } catch (err) {
      out.length = had
      cal.slow.add(e)
      console.error(`calendar: an event is left out: ${err instanceof Error ? err.message : err}`)
    }
  }
  const single = (e: ICAL.Event) => add(e, e.startDate, e.endDate)
  // All at once, as there can be thousands; one by one if something is wrong with one of them (its time zone's rules, say).
  try {
    limited(EVENT_MS * 3, () => cal.single.forEach(single))
  } catch {
    out.length = 0
    for (const e of cal.single) one(e, () => single(e))
  }
  for (const e of cal.series) one(e, () => series(e))
  return out
}

const dayStart = (day: string) => {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d)
}
const nextDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)

/** One calendar's events from `from` to `to` (days, both included): an item for each day an event is on. */
export function itemsOf(cal: Parsed, c: { id: string; name: string; color: string; url: string }, from: string, to: string): CalItem[] {
  const fromMs = dayStart(from).getTime()
  const toMs = nextDay(dayStart(to)).getTime()
  const me = ownerOf(c.url)
  const out: CalItem[] = []
  for (const { e, start, end } of occurrences(cal, fromMs, toMs)) {
    if (off(e, me)) continue
    const a = start.toJSDate().getTime()
    const b = Math.max(a, end.toJSDate().getTime())
    const uid = createHash('sha1').update(e.uid ?? e.summary ?? '').digest('base64url').slice(0, 12)
    let d = new Date(Math.max(a, fromMs))
    d = new Date(d.getFullYear(), d.getMonth(), d.getDate())
    // An all-day event ends at the start of the day after its last; so may one that ends at midnight.
    for (; d.getTime() < toMs && (d.getTime() < b || d.getTime() <= a); d = nextDay(d)) {
      const day = ymd(d)
      const next = nextDay(d).getTime()
      const allDay = start.isDate || (a <= d.getTime() && b >= next)
      const id = `e:${c.id}:${uid}:${a}:${day}`
      out.push({
        id,
        day,
        kind: 'event',
        time: allDay ? null : Math.max(a, d.getTime()),
        end: allDay || b === a ? undefined : Math.min(b, next),
        title: e.summary?.trim() || '(No title)',
        sub: c.name,
        href: calendarHref({ date: day }, id),
        color: c.color,
        calendar: c.id,
        location: e.location?.slice(0, 500) || undefined,
        description: plain(e.description),
      })
    }
  }
  return out
}

/** A description as text: Google writes some HTML in them. */
function plain(s: string | null) {
  if (!s) return undefined
  const text = s
    .slice(0, 20_000)
    .replace(/<br\s*\/?>|<\/(p|li|div)>/gi, '\n')
    .replace(/<\/?[a-z][^<>]*>/gi, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .trim()
  return text.slice(0, 4000) || undefined
}

// ── Fetching ─────────────────────────────────────────────────────────────────────────────

/** webcal:// is https:// by another name. */
function address(raw: string) {
  const s = raw.trim().replace(/^webcals?:\/\//i, 'https://')
  if (s.length > 2000 || !/^https?:\/\/\S+$/i.test(s) || !URL.canParse(s)) throw new Error('The address starts with https:// (or webcal://)')
  return s
}

async function read(url: string, fetcher: Fetcher) {
  const text = await fetcher(url)
  if (text === null) throw new Error('Couldn’t read that address. Copy the whole iCal address again.')
  try {
    return { text, cal: parseCalendar(text) }
  } catch {
    throw new Error('That address isn’t an iCal calendar. In Google it’s the “Secret address in iCal format”.')
  }
}

/** Fetches a calendar again; a failure keeps the last copy and is shown in Settings. */
export function refreshCalendar(id: string, fetcher: Fetcher = fetchCalendarText): Promise<void> {
  const running = state.running.get(id)
  if (running) return running
  const c = stored().find((x) => x.id === id)
  if (!c) return Promise.resolve()
  const run = read(c.url, fetcher)
    .then(({ text }) => {
      // Removed meanwhile: nothing to keep.
      if (!stored().some((x) => x.id === id)) return
      const changed = !fs.existsSync(file(id)) || fs.readFileSync(file(id), 'utf8') !== text
      keep(id, text)
      state.failed.delete(id)
      if (changed) notify('calendar')
    })
    .catch(() => void state.failed.set(id, Date.now()))
    .finally(() => state.running.delete(id))
  state.running.set(id, run)
  return run
}

function cached(id: string): Parsed | null {
  const at = readAt(id)
  if (at === null) return null
  const hit = state.parsed.get(id)
  if (hit?.at === at) return hit.events
  let events: Parsed | null = null
  try {
    events = parseCalendar(fs.readFileSync(file(id), 'utf8'))
  } catch (e) {
    console.error(`calendar: its copy can't be read: ${e instanceof Error ? e.message : e}`)
  }
  state.parsed.set(id, { at, events })
  return events
}

/** Every calendar's events for these days, from the last copies; old ones are fetched again meanwhile. */
export async function outsideEvents(from: string, to: string, fetcher: Fetcher = fetchCalendarText): Promise<CalItem[]> {
  const out: CalItem[] = []
  for (const c of stored()) {
    const at = readAt(c.id)
    // A failed one waits FRESH_MS too, rather than being tried on every look.
    const last = Math.max(at ?? 0, state.failed.get(c.id) ?? 0)
    if (Date.now() - last > FRESH_MS) {
      const run = refreshCalendar(c.id, fetcher)
      if (at === null) await run // no copy yet (a restored data folder): wait for it
    }
    const cal = cached(c.id)
    try {
      // Not all as arguments of one push: too many of them fail.
      if (cal) for (const item of itemsOf(cal, c, from, to)) out.push(item)
    } catch (e) {
      console.error(`calendar ${c.name}: ${e instanceof Error ? e.message : e}`)
    }
  }
  return out
}

/**
 * Today for a job's run (/api/calendar-today, a job with `calendar = true`): each event's time, title
 * and link, nothing else (no place, description or guests). Calendars past FRESH_MS are read first.
 */
export async function todayForRuns(now = new Date(), fetcher: Fetcher = fetchCalendarText) {
  const list = stored()
  await Promise.all(list.filter((c) => Date.now() - (readAt(c.id) ?? 0) > FRESH_MS).map((c) => refreshCalendar(c.id, fetcher)))
  const day = ymd(now)
  const hm = (ms: number) => new Date(ms).toTimeString().slice(0, 5)
  const events = (await outsideEvents(day, day, fetcher))
    .sort((a, b) => (a.time ?? 0) - (b.time ?? 0))
    .map((e) => ({
      when: e.time == null ? 'all day' : e.end ? `${hm(e.time)}–${hm(e.end)}` : hm(e.time),
      title: e.title.replace(/[\s[\]]+/g, ' ').trim().slice(0, 120),
      href: e.href,
    }))
  return { calendars: list.length, events, stale: list.filter((c) => state.failed.has(c.id)).map((c) => c.name) }
}

// ── Settings ─────────────────────────────────────────────────────────────────────────────

/** Adds a calendar, once it has been read. Returns its name and how many events the next 7 days have. */
export async function addCalendar(raw: string, name = '', fetcher: Fetcher = fetchCalendarText) {
  const url = address(raw)
  if (stored().some((c) => c.url === url)) throw new Error('That calendar is here already')
  const { text, cal } = await read(url, fetcher)
  const list = stored()
  const c: Stored = {
    id: randomUUID().slice(0, 8),
    name: (name.trim() || cal.name || 'Calendar').slice(0, 60),
    url,
    color: COLORS.find((x) => !list.some((y) => y.color === x)) ?? COLORS[list.length % COLORS.length],
  }
  const now = new Date()
  const week = itemsOf(cal, c, ymd(now), ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 6)))
  keep(c.id, text)
  save([...list, c])
  notify('calendar')
  return { name: c.name, upcoming: new Set(week.map((x) => x.id.slice(0, x.id.lastIndexOf(':')))).size }
}

export function renameCalendar(id: string, name: string) {
  const n = name.trim().slice(0, 60)
  if (!n) throw new Error('Give it a name')
  save(stored().map((c) => (c.id === id ? { ...c, name: n } : c)))
  notify('calendar')
}

export function removeCalendar(id: string) {
  save(stored().filter((c) => c.id !== id))
  fs.rmSync(file(id), { force: true })
  state.parsed.delete(id)
  state.failed.delete(id)
  notify('calendar')
}
