// Merging two edits of one note made from the same version, line by line (as git does), so a save
// over a note that changed elsewhere (another device, a job, an edit typed offline) only asks when
// both sides changed the same lines. Shared by the server (a save) and the page (a restored draft).

/** base[start, end) became `lines`. A pure insertion has start === end. */
type Hunk = { start: number; end: number; lines: string[] }

/** Past this many cells the middle is taken as one change: still right, only coarser. */
const MAX_CELLS = 4_000_000

function diff(a: string[], b: string[]): Hunk[] {
  let pre = 0
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++
  let suf = 0
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++
  const x = a.slice(pre, a.length - suf)
  const y = b.slice(pre, b.length - suf)
  if (!x.length && !y.length) return []
  const n = x.length
  const m = y.length
  if (!n || !m || (n + 1) * (m + 1) > MAX_CELLS) return [{ start: pre, end: pre + n, lines: y }]
  // Longest common subsequence, from the end, so the walk below goes forward.
  const w = m + 1
  const L = new Uint32Array((n + 1) * w)
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      L[i * w + j] = x[i] === y[j] ? L[(i + 1) * w + j + 1] + 1 : Math.max(L[(i + 1) * w + j], L[i * w + j + 1])
  const hunks: Hunk[] = []
  let cur: Hunk | null = null
  let i = 0
  let j = 0
  while (i < n || j < m) {
    if (i < n && j < m && x[i] === y[j]) {
      if (cur) hunks.push(cur)
      cur = null
      i++
      j++
      continue
    }
    cur ??= { start: pre + i, end: pre + i, lines: [] }
    if (j < m && (i === n || L[i * w + j + 1] >= L[(i + 1) * w + j])) cur.lines.push(y[j++])
    else {
      i++
      cur.end = pre + i
    }
  }
  if (cur) hunks.push(cur)
  return hunks
}

const same = (a: Hunk, b: Hunk) => a.start === b.start && a.end === b.end && a.lines.join('\n') === b.lines.join('\n')
const isInsert = (h: Hunk) => h.start === h.end

/** Two changes, one from each side, that can't both be kept: they touch the same lines. */
function clash(a: Hunk, b: Hunk) {
  if (isInsert(a) && isInsert(b)) return false // both kept, one after the other
  if (isInsert(a)) return b.start < a.start && a.start < b.end
  if (isInsert(b)) return a.start < b.start && b.start < a.end
  return a.start < b.end && b.start < a.end
}

/** The first stretch both sides changed differently: the base's lines there and what each made of them. */
export type Clash = { base: string[]; mine: string[]; theirs: string[] }

/**
 * `mine` and `theirs` both started from `base`: the text with both sets of changes, or null when
 * they changed the same lines differently (then a person has to choose). Lines both sides added at
 * the same place are all kept, theirs first.
 */
export function merge3(base: string, mine: string, theirs: string): string | null {
  const r = mergeOrClash(base, mine, theirs)
  return 'text' in r ? r.text : null
}

/** merge3, saying where the two clash when they do. */
export function mergeOrClash(base: string, mine: string, theirs: string): { text: string } | { clash: Clash } {
  if (mine === theirs || base === theirs) return { text: mine }
  if (base === mine) return { text: theirs }
  const b = base.split('\n')
  const ours = diff(b, mine.split('\n'))
  const other = diff(b, theirs.split('\n')).filter((t) => !ours.some((o) => same(o, t)))
  for (const o of ours)
    for (const t of other)
      if (clash(o, t)) {
        const start = Math.min(o.start, t.start)
        const end = Math.max(o.end, t.end)
        return { clash: { base: b.slice(start, end), mine: o.lines, theirs: t.lines } }
      }
  // Same-place insertions with the same text: once.
  const all = [...other.map((h) => ({ h, side: 0 })), ...ours.map((h) => ({ h, side: 1 }))].sort(
    (p, q) => p.h.start - q.h.start || Number(!isInsert(p.h)) - Number(!isInsert(q.h)) || p.side - q.side,
  )
  const out: string[] = []
  let pos = 0
  let last: Hunk | null = null
  for (const { h } of all) {
    if (last && isInsert(h) && isInsert(last) && h.start === last.start && h.lines.join('\n') === last.lines.join('\n')) continue
    out.push(...b.slice(pos, h.start), ...h.lines)
    pos = h.end
    last = h
  }
  out.push(...b.slice(pos))
  return { text: out.join('\n') }
}

/**
 * The changes that turn `a` into `b`, in `a`'s character positions, line by line: for an editor to
 * take in a change made elsewhere without moving the cursor or the scroll away from where you are.
 */
export function textChanges(a: string, b: string): { from: number; to: number; insert: string }[] {
  const al = a.split(/(?<=\n)/)
  const at: number[] = [0]
  for (const l of al) at.push(at[at.length - 1] + l.length)
  return diff(al, b.split(/(?<=\n)/)).map((h) => ({ from: at[h.start], to: at[h.end], insert: h.lines.join('') }))
}
