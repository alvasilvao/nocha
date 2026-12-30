// A daily note with its to-dos at the bottom: the text as written, then `## To do` (the open ones),
// then `## Done` (Settings → Notes; server/tidy-todos.server.ts runs it once a note is left alone).
// Lines are only moved, never reworded. Shared by the server and the page.
//
// What moves: `- [ ]` and `- [x]` items (`- [/]`, in progress, is open; `- [-]`, cancelled, goes with the done ones) at the start of a line, with what's indented under them, the
// open ones with a 📅 first, soonest on top, the rest in the order they were in. Everything else is text and keeps its order: also what was typed under
// the two headings, which goes back up. Items inside a quote, code, or another item stay where they are.
import { mergeOrClash, type Clash } from './merge3'
import { isClosed, parseTodo, statusOf } from './todo-fields'

const TASK = /^(?:[-*+]|\d+[.)])\s+\[([ xX/-])\](?:\s+(.*\S))?\s*$/
const FENCE = /^\s*(```|~~~)/
const HEADING = /^#{1,2}\s/
const OPEN_HEADING = /^##\s+to[ -]?dos?\s*$/i
const DONE_HEADING = /^##\s+done\s*$/i
const EMPTY_ITEM = /^(?:[-*+]|\d+[.)])\s*$/
const LIST_ITEM = /^\s*[-*+]\s+\S/
const FRONTMATTER = /^---\n(?:[\s\S]*?\n)?---[ \t]*(?:\n|$)/

const isTodoHeading = (l: string) => OPEN_HEADING.test(l) || DONE_HEADING.test(l)
const blank = (l: string) => !l.trim()

/** The end (not included) of the item at `i`: its indented lines are part of it, over blank ones and in code. */
function itemEnd(lines: string[], i: number) {
  let end = i + 1
  let fence = false
  for (let k = i + 1; k < lines.length; k++) {
    if (blank(lines[k])) continue
    if (!fence && !/^\s/.test(lines[k])) break
    if (FENCE.test(lines[k])) fence = !fence
    end = k + 1
  }
  return end
}

type Part = { kind: 'text' | 'open' | 'done' | 'heading' | 'empty'; lines: string[] }

/** The note's lines in order, each to-do with what's under it. */
function partsOf(lines: string[]): Part[] {
  const parts: Part[] = []
  let fence = false
  // Under one of the two headings: an empty `- ` there is a leftover, not text.
  let under = false
  for (let i = 0; i < lines.length; ) {
    const l = lines[i]
    if (FENCE.test(l)) fence = !fence
    else if (!fence) {
      const task = TASK.exec(l)
      if (task) {
        const end = itemEnd(lines, i)
        const kind = !task[2] && end === i + 1 ? 'empty' : isClosed(statusOf(task[1])) ? 'done' : 'open'
        parts.push({ kind, lines: lines.slice(i, end) })
        i = end
        continue
      }
      if (HEADING.test(l)) under = isTodoHeading(l)
      if (isTodoHeading(l) && holdsTodos(lines, i)) {
        parts.push({ kind: 'heading', lines: [l] })
        i++
        continue
      }
      if (under && EMPTY_ITEM.test(l)) {
        parts.push({ kind: 'empty', lines: [l] })
        i++
        continue
      }
    }
    parts.push({ kind: 'text', lines: [l] })
    i++
  }
  return parts
}

/** Whether the heading at `i` is over to-dos, or over nothing: with only text under it, it's the text's. */
function holdsTodos(lines: string[], i: number) {
  let text = false
  for (let k = i + 1; k < lines.length && !HEADING.test(lines[k]); k++) {
    if (TASK.test(lines[k])) return true
    if (!blank(lines[k]) && !EMPTY_ITEM.test(lines[k])) text = true
  }
  return !text
}

export type TodoSection = {
  kind: 'open' | 'done'
  /** The heading's line, and the end (not included) of the to-dos right under it; from 0. */
  heading: number
  end: number
  /** How many there are: the open ones under To do, the ticked ones under Done. */
  count: number
}

/**
 * The `## To do` and `## Done` sections with to-dos right under them (components/section-folds.ts). One ends
 * at the first line that isn't one of its to-dos: what was added under them, not tidied yet, isn't in it.
 */
export function todoSections(lines: string[]): TodoSection[] {
  const out: TodoSection[] = []
  let fence = false
  for (let i = 0; i < lines.length; i++) {
    if (FENCE.test(lines[i])) fence = !fence
    if (fence || !isTodoHeading(lines[i])) continue
    const s: TodoSection = { kind: DONE_HEADING.test(lines[i]) ? 'done' : 'open', heading: i, end: i + 1, count: 0 }
    for (let k = i + 1; k < lines.length; ) {
      if (blank(lines[k])) {
        k++
        continue
      }
      const task = TASK.exec(lines[k])
      const done = !!task && isClosed(statusOf(task[1]))
      if (!task || (s.kind === 'done' && !done)) break
      if (task[2] && done === (s.kind === 'done')) s.count++
      s.end = k = itemEnd(lines, k)
    }
    if (s.end > i + 1) out.push(s)
    i = s.end - 1
  }
  return out
}

/** The text's lines with the to-dos taken out: no gap left where they were, and no two paragraphs run together. */
function textOf(parts: Part[]) {
  const out: string[] = []
  let gap = false
  for (const p of parts) {
    if (p.kind !== 'text') {
      gap = true
      continue
    }
    const [l] = p.lines
    const before = out.at(-1)
    if (gap && before === undefined && blank(l)) continue
    if (gap && before !== undefined) {
      if (blank(l) && blank(before)) continue
      // A list going on under the headings it was typed below: one list again.
      if (LIST_ITEM.test(l) && blank(before) && LIST_ITEM.test(out.at(-2) ?? '')) out.pop()
      if (!blank(l) && !blank(before) && !LIST_ITEM.test(l)) out.push('')
    }
    gap = false
    out.push(l)
  }
  while (out.length && blank(out[out.length - 1])) out.pop()
  return out
}

/** The note with its to-dos at the bottom; the same text when they're there already, or there are none. */
export function tidyTodos(body: string): string {
  if (body.includes('\r')) return body
  const front = FRONTMATTER.exec(body)?.[0] ?? ''
  const lines = body.slice(front.length).split('\n')
  const parts = partsOf(lines)
  const open = byDay(parts.filter((p) => p.kind === 'open')).flatMap((p) => p.lines)
  const done = linesOf(parts, 'done')
  if (!open.length && !done.length) return body
  // An empty line on top when there's no text: somewhere to write.
  const text = textOf(parts)
  const out = text.length ? text : ['']
  if (open.length) out.push('', headingOf(lines, OPEN_HEADING) ?? '## To do', ...open)
  if (done.length) out.push('', headingOf(lines, DONE_HEADING) ?? '## Done', ...done)
  // Only blank lines differ: tidy as it is.
  const written = (ls: string[]) => ls.filter((l) => !blank(l)).join('\n')
  if (written(out) === written(lines)) return body
  // Never a to-do lost: a code block left open in the text would swallow them.
  const after = partsOf(out)
  if (linesOf(after, 'open').join('\n') !== open.join('\n') || linesOf(after, 'done').join('\n') !== done.join('\n')) return body
  return (front && !front.endsWith('\n') ? front + '\n' : front) + out.join('\n') + '\n'
}

const linesOf = (parts: Part[], kind: Part['kind']) => parts.filter((p) => p.kind === kind).flatMap((p) => p.lines)

/** Open to-dos by day, then time (a day's without one after its timed ones), then those without a day, as on the To-do page. */
function byDay(todos: Part[]) {
  const due = (p: Part) => {
    const { day, start } = parseTodo(TASK.exec(p.lines[0])?.[2] ?? '')
    return day ? `${day} ${String(start ?? 9999).padStart(4, '0')}` : '~'
  }
  return todos
    .map((p) => ({ p, at: due(p) }))
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
    .map(({ p }) => p)
}

const headingOf = (lines: string[], re: RegExp) => lines.find((l) => re.test(l))

/**
 * Where the text ends in a note with its to-dos at the bottom (just before the blank line over their
 * heading): where writing goes on. The note's end when its bottom isn't only to-dos.
 */
export function textEnd(body: string): number {
  const front = FRONTMATTER.exec(body)?.[0].length ?? 0
  const lines = body.slice(front).split('\n')
  const parts = partsOf(lines)
  let last = parts.length
  while (last > 0 && (parts[last - 1].kind !== 'text' || blank(parts[last - 1].lines[0]))) last--
  // From the first heading after the text: a to-do right under the text, with none over it, is still being written.
  const rest = parts.slice(last)
  const first = rest.find((p) => p.kind !== 'text')
  if (first?.kind !== 'heading') return body.length
  // No line of its own to write on.
  if (last === 0) return rest[0] === first ? body.length : front
  const at = parts.slice(0, last).flatMap((p) => p.lines)
  return front + at.join('\n').length
}

/**
 * An edit (`mine`, made from `base`) of a note that now reads `theirs`. If all that happened to it is the
 * tidying, what was typed wins as it is (it's tidied again later): moved lines would only clash with it.
 */
export function mergeEdit(base: string, mine: string, theirs: string): { text: string } | { clash: Clash } {
  if (theirs !== base && mine !== base && tidyTodos(base) === theirs) return { text: mine }
  return mergeOrClash(base, mine, theirs)
}
