// What changed in a note, in words and line by line: New in notes' cards and list
// (server/notes-new.server.ts), and the line kept with each change (server/note-changes.server.ts).
// All from the text itself: it says what changed, never why.
import { noteName } from './post-title'

/** A bit of a line; `hot`: the words that changed. */
export type Bit = { t: string; hot?: true }
/** A line added, removed, or reworded (as it was and as it is), under a heading ('' before the first). */
export type DiffLine = { under: string; was?: string; now?: string }

const HEADING = /^#{1,6}\s+(.*)$/
/** Pairing old lines with new ones compares each with each: not for a note rewritten whole. */
const PAIR_MAX = 200
/** Alike enough to be one line reworded, not one gone and another new. */
const ALIKE = 0.6

type At = { text: string; under: string }

function linesOf(body: string): At[] {
  const out: At[] = []
  let under = ''
  for (const text of body.split('\n')) {
    if (!text.trim()) continue
    const h = HEADING.exec(text)
    if (h) {
      under = h[1].trim()
      out.push({ text, under })
    } else out.push({ text, under })
  }
  return out
}

/** Its words, less where links go: two links to one site aren't alike for that. */
const wordsOf = (l: string) =>
  l
    .replace(/\]\([^)]*\)/g, ']')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\[\[[^\]|]*\|/g, '')
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) ?? []

function alike(a: string[], b: string[]) {
  if (!a.length || !b.length) return 0
  const left = new Map<string, number>()
  for (const w of a) left.set(w, (left.get(w) ?? 0) + 1)
  let both = 0
  for (const w of b) {
    const n = left.get(w) ?? 0
    if (n > 0) {
      both++
      left.set(w, n - 1)
    }
  }
  return (2 * both) / (a.length + b.length)
}

/** What's in `list` and not in `other`, as many times as it's there. Blank lines and order don't count. */
function only(list: At[], other: At[]) {
  const left = new Map<string, number>()
  for (const l of other) left.set(l.text, (left.get(l.text) ?? 0) + 1)
  return list.filter((l) => {
    const n = left.get(l.text) ?? 0
    if (n > 0) left.set(l.text, n - 1)
    return n === 0
  })
}

/** The lines that differ, by heading: in the order of the note now, then those under headings now gone. */
export function diffLines(was: string, now: string): DiffLine[] {
  const before = linesOf(was)
  const after = linesOf(now)
  const gone = only(before, after)
  const added = only(after, before)
  const pair = new Map<At, At>()
  if (gone.length <= PAIR_MAX && added.length <= PAIR_MAX) {
    const goneWords = gone.map((l) => wordsOf(l.text))
    const found: { n: At; g: At; score: number }[] = []
    for (const n of added) {
      const words = wordsOf(n.text)
      gone.forEach((g, i) => {
        const score = alike(words, goneWords[i])
        if (score >= ALIKE) found.push({ n, g, score })
      })
    }
    const taken = new Set<At>()
    for (const { n, g } of found.sort((a, b) => b.score - a.score)) {
      if (pair.has(n) || taken.has(g)) continue
      pair.set(n, g)
      taken.add(g)
    }
  }
  const paired = new Set(pair.values())
  const out: DiffLine[] = [
    ...added.map((n) => ({ under: n.under, now: n.text, ...(pair.has(n) && { was: pair.get(n)!.text }) })),
    ...gone.filter((g) => !paired.has(g)).map((g) => ({ under: g.under, was: g.text })),
  ]
  const order = [...new Set([...after, ...before].map((l) => l.under))]
  return out.sort((a, b) => order.indexOf(a.under) - order.indexOf(b.under))
}

export const isHeading = (l: string) => HEADING.test(l)

export type Counts = { added: number; edited: number; removed: number }
/** How many of each. Headings count only when they're all there is. */
export function countsOf(lines: DiffLine[]): Counts {
  const c = { added: 0, edited: 0, removed: 0 }
  const text = lines.filter((l) => !isHeading(l.now ?? l.was!))
  for (const l of text.length ? text : lines) c[l.was === undefined ? 'added' : l.now === undefined ? 'removed' : 'edited']++
  return c
}

/** The note whose mention is all that was added ("- [[Daily/2026-12-28]] lunch" under ## Mentions), or null. */
export function mentionedIn(lines: DiffLine[]) {
  const said = lines.filter((l) => !l.now || !isHeading(l.now))
  if (!said.length || said.some((l) => l.was !== undefined || l.under !== 'Mentions')) return null
  const ids = said.map((l) => /\[\[([^\]|#]+)/.exec(l.now!)?.[1])
  return ids[0] && ids.every((id) => id === ids[0]) ? ids[0] : null
}

// ── A reworded line, with its changed words ─────────────────────────────────────────────────────

const WORDS_MAX = 400
/** Words the same that stay on each side of a change; the rest is "…". */
const AROUND = 4

/** Both versions of a line, the changed words marked, long stretches that are the same cut short. */
export function wordDiff(was: string, now: string): { was: Bit[]; now: Bit[] } {
  const a = was.split(/\s+/).filter(Boolean)
  const b = now.split(/\s+/).filter(Boolean)
  if (a.length > WORDS_MAX || b.length > WORDS_MAX) return { was: [{ t: was }], now: [{ t: now }] }
  // The longest run of words in both, in order.
  const len = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--) len[i][j] = a[i] === b[j] ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1])
  const keptA = new Set<number>()
  const keptB = new Set<number>()
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i] === b[j]) {
      keptA.add(i++)
      keptB.add(j++)
    } else if (len[i + 1][j] >= len[i][j + 1]) i++
    else j++
  }
  return { was: bits(a, keptA), now: bits(b, keptB) }
}

function bits(words: string[], kept: Set<number>): Bit[] {
  const runs: { hot: boolean; words: string[] }[] = []
  words.forEach((w, i) => {
    const hot = !kept.has(i)
    if (runs.at(-1)?.hot === hot) runs.at(-1)!.words.push(w)
    else runs.push({ hot, words: [w] })
  })
  return runs.map((r, i) => {
    let ws = r.words
    const first = i === 0
    const last = i === runs.length - 1
    // Nothing marked on this side (words only added, or only gone): its start is enough.
    if (!r.hot && first && last) ws = ws.length > 3 * AROUND ? [...ws.slice(0, 3 * AROUND), '…'] : ws
    else if (!r.hot && ws.length > 2 * AROUND + 1) ws = [...(first ? [] : ws.slice(0, AROUND)), '…', ...(last ? [] : ws.slice(-AROUND))]
    const t = ws.join(' ') + (last ? '' : ' ')
    return r.hot ? { t, hot: true as const } : { t }
  })
}

// ── In words ───────────────────────────────────────────────────────────────────────────────────

/** What was done to a note, for the run's sentence. `quiet`: no line of text is new, gone or reworded. */
export type Did = 'created' | 'mention' | 'added' | 'edited' | 'removed' | 'moved' | 'changed' | 'quiet'

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const joined = (l: string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`)

/** "reworded 3 lines, added 2, removed 1"; '' with none. */
export function countWords({ edited, added, removed }: Counts) {
  const parts = ([['reworded', edited], ['added', added], ['removed', removed]] as const).filter(([, n]) => n > 0)
  return parts.map(([w, n], i) => `${w} ${i === 0 ? plural(n, 'line') : n}`).join(', ')
}

export const didOf = ({ edited, added, removed }: Counts): Did => (edited || (added && removed) ? 'edited' : added ? 'added' : removed ? 'removed' : 'quiet')

const NEW: Record<string, string> = { People: 'New person', Places: 'New place', Topics: 'New topic' }
export const newWords = (id: string) => (id.includes('/') && NEW[id.split('/')[0]]) || 'New note'
export const QUIET = 'Only spacing, order or properties'
export const mentionWords = (id: string) => `Mentioned in ${noteName(id)}`

/** The line kept with a change (note-changes.server.ts `summarize`, today's and older ones), in words. */
export function readSummary(summary: string, id: string): { did: Did; words: string } {
  if (summary === 'new note') return { did: 'created', words: newWords(id) }
  if (summary === 'changed spacing' || summary === 'changed properties') return { did: 'quiet', words: QUIET }
  if (summary.startsWith('moved from ')) return { did: 'moved', words: capital(summary) }
  if (summary.startsWith('mentioned in ')) return { did: 'mention', words: mentionWords(summary.slice('mentioned in '.length)) }
  if (/^added \d+ lines? under ## Mentions$/.test(summary)) return { did: 'mention', words: 'New mention' }
  const n = (re: RegExp) => Number(re.exec(summary)?.[1] ?? 0)
  const counts = { edited: n(/\breworded (\d+)/), added: n(/\badded (\d+)/), removed: n(/\bremoved (\d+)/) }
  const did = didOf(counts)
  const under = / under #+ (.+)$/.exec(summary)?.[1]
  return did === 'quiet' ? { did: 'changed', words: capital(summary) } : { did, words: capital(countWords(counts)) + (under ? ` under ${under}` : '') }
}

const SAYS: [Did, string][] = [
  ['created', 'created'],
  ['mention', 'added mentions to'],
  ['added', 'added to'],
  ['edited', 'edited'],
  ['changed', 'changed'],
  ['removed', 'removed lines from'],
  ['moved', 'moved'],
]
const NAMES_MAX = 3

/** A run in a sentence: "Created Ferrara, Hampus and Marcella, and added mentions to Nocha". */
export function runSays(notes: { title: string; did: Did }[]) {
  const parts = SAYS.flatMap(([did, verb]) => {
    const names = notes.filter((n) => n.did === did).map((n) => noteName(n.title)).sort((a, b) => a.localeCompare(b))
    if (!names.length) return []
    // Not "and 1 more": its name is as short.
    const shown = names.length > NAMES_MAX + 1 ? [...names.slice(0, NAMES_MAX), `${names.length - NAMES_MAX} more`] : names
    return [`${verb} ${joined(shown)}`]
  })
  if (!parts.length) return `Small formatting changes in ${notes.length === 1 ? noteName(notes[0].title) : `${notes.length} notes`}`
  // A comma before the last "and" too: the names have their own.
  return capital(parts.length < 2 ? parts[0] : `${parts.slice(0, -1).join(', ')}, and ${parts.at(-1)}`)
}
