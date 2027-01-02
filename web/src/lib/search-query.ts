// Search's filters: `in:~football`, `from:me`, `before:2026-12-01`, `after:yesterday`,
// `on:today`, `has:link` (image, reaction, thread, reminder). The rest of what's typed are the words.
// Read here so the page and the server agree (functions/messages.ts searchMessages, functions/notes.ts).

export const HAS = ['link', 'image', 'reaction', 'thread', 'reminder'] as const
export type Has = (typeof HAS)[number]

export type SearchQuery = {
  words: string // what's left to match as text
  in?: string // a channel's name or id ('~' dropped, or a '#'), or a notes folder
  from?: string // an author: 'me', a bot's id or its shown name
  after?: number // ms: from the start of the day after the one named (after: is exclusive)
  before?: number // ms: before the start of the day named
  has: Has[]
}

const DAY_MS = 86_400_000

/** The start of a day named as YYYY-MM-DD, YYYY-MM, today or yesterday (local time); null if not a day. */
export function dayStart(v: string, now = new Date()): { start: number; end: number } | null {
  const s = v.toLowerCase()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  if (s === 'today') return { start: today.getTime(), end: today.getTime() + DAY_MS }
  if (s === 'yesterday') {
    const y = new Date(today)
    y.setDate(y.getDate() - 1)
    return { start: y.getTime(), end: today.getTime() }
  }
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (d) {
    const start = new Date(+d[1], +d[2] - 1, +d[3])
    if (start.getMonth() !== +d[2] - 1) return null
    const end = new Date(start)
    end.setDate(end.getDate() + 1)
    return { start: start.getTime(), end: end.getTime() }
  }
  const m = /^(\d{4})-(\d{2})$/.exec(s)
  if (m && +m[2] >= 1 && +m[2] <= 12) return { start: new Date(+m[1], +m[2] - 1, 1).getTime(), end: new Date(+m[1], +m[2], 1).getTime() }
  return null
}

const FILTER = /(?:^|\s)(in|from|before|after|on|during|has):(?:"([^"]*)"|(\S+))/gi

/** Splits what's typed into words and filters. A filter that doesn't make sense stays a word. */
export function parseSearch(q: string, now = new Date()): SearchQuery {
  const out: SearchQuery = { words: '', has: [] }
  const words = q.replace(FILTER, (all, key: string, quoted: string | undefined, bare: string | undefined) => {
    const v = (quoted ?? bare ?? '').trim()
    if (!v) return all
    const k = key.toLowerCase()
    if (k === 'in') out.in = v.replace(/^[~#]/, '')
    else if (k === 'from') out.from = v.replace(/^@/, '')
    else if (k === 'has') {
      const h = v.toLowerCase().replace(/s$/, '') as Has
      if (!HAS.includes(h)) return all
      if (!out.has.includes(h)) out.has.push(h)
    } else {
      const day = dayStart(v, now)
      if (!day) return all
      if (k === 'before') out.before = day.start
      else if (k === 'after') out.after = day.end
      else {
        out.after = day.start
        out.before = day.end
      }
    }
    return ' '
  })
  out.words = words.replace(/\s+/g, ' ').trim()
  return out
}

/** Whether anything other than words narrows the search. */
export const hasFilters = (s: SearchQuery) =>
  s.in !== undefined || s.from !== undefined || s.after !== undefined || s.before !== undefined || s.has.length > 0

/** Notes have no author, reactions, threads or reminders: those filters leave them out. */
export const notesApply = (s: SearchQuery) => s.from === undefined && s.has.every((h) => h === 'link' || h === 'image')

/** Each filter with an example, for the Search page and Help. */
export const SEARCH_TIPS: [example: string, what: string][] = [
  ['in:~journal', 'in a channel, or a notes folder'],
  ['from:me', 'by me, or by an agent (its id or name)'],
  ['after:2026-12-01', 'after a day (also today, yesterday)'],
  ['before:2026-12', 'before a day or a month'],
  ['on:yesterday', 'on one day, or in one month'],
  ['has:link', 'with a link (also image, reaction, thread, reminder)'],
]
