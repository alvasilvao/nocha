// A note's properties as fields to edit (components/PropertiesSheet.tsx), and back into its frontmatter. Only what's changed is
// written again: every other line stays exactly as it was, comments too. One this can't read whole (nested, several lines of
// text, a comment in it) is `raw`: it's kept, and edited as text.
import { splitFrontmatter } from '#/lib/tags'

export type Kind = 'text' | 'list' | 'date' | 'check'
export type Value = string | string[] | boolean
/** `from`: which of the frontmatter's blocks it is; null for a new one. */
export type Field = { from: number | null; key: string; kind: Kind | 'raw'; value: Value }

type Block = { key: string | null; lines: string[] }

const KEY = /^([^\s#:\-"'[\]{},&*!|>%@`?][^:]*?)\s*:(?:\s+(.*))?$/
/** Lists as Obsidian has them, whatever is written. */
const LISTS = /^(?:tags?|alias(?:es)?|cssclass(?:es)?)$/i

function blocksOf(frontmatter: string): Block[] {
  const out: Block[] = []
  for (const line of frontmatter ? frontmatter.split('\n') : []) {
    const m = KEY.exec(line)
    if (m) out.push({ key: m[1], lines: [line] })
    else if (out.length && out[out.length - 1].key !== null) out[out.length - 1].lines.push(line)
    else out.push({ key: null, lines: [line] })
  }
  // Blank lines and comments after one are nobody's.
  return out.flatMap((b) => {
    let end = b.lines.length
    while (b.key !== null && end > 1 && /^\s*(?:#.*)?$/.test(b.lines[end - 1])) end--
    return end < b.lines.length ? [{ key: b.key, lines: b.lines.slice(0, end) }, { key: null, lines: b.lines.slice(end) }] : [b]
  })
}

/** A value on one line as its words; null if it's more than that. */
function scalar(written: string): string | null {
  const s = written.trim()
  if (s.startsWith('"')) {
    try {
      const v: unknown = JSON.parse(s)
      return typeof v === 'string' && !v.includes('\n') ? v : null
    } catch {
      return null
    }
  }
  if (s.startsWith("'")) return /^'(?:[^']|'')*'$/.test(s) ? s.slice(1, -1).replace(/''/g, "'") : null
  // [[A note]] without quotes, as people write it.
  if (/^\[\[[^[\]]+\]\]$/.test(s)) return s
  return /^[[\]{},&*!|>%@`]|^[-?:](?:\s|$)|\s#|:(?:\s|$)/.test(s) ? null : s
}

const FLOW_ITEM = /\s*("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^,"'[\]{}][^,[\]{}]*)\s*(?:,|$)/y
function flowItems(inside: string): string[] | null {
  const out: string[] = []
  FLOW_ITEM.lastIndex = 0
  while (inside.slice(FLOW_ITEM.lastIndex).trim()) {
    const m = FLOW_ITEM.exec(inside)
    const v = m && scalar(m[1])
    if (v === null || v === undefined) return null
    out.push(v)
  }
  return out
}

function read({ key, lines }: Block): { kind: Field['kind']; value: Value } {
  const raw = { kind: 'raw' as const, value: lines.join('\n') }
  const written = (KEY.exec(lines[0])?.[2] ?? '').trim()
  const list = LISTS.test(key!)
  if (lines.length > 1) {
    if (written) return raw
    const items = lines.slice(1).map((l) => /^\s*-\s+(.*)$/.exec(l)?.[1])
    const values = items.map((i) => (i === undefined ? null : scalar(i)))
    return values.every((v) => v !== null) ? { kind: 'list', value: values } : raw
  }
  const flow = /^\[(?!\[)(.*)\]$/.exec(written)
  if (flow) {
    const items = flowItems(flow[1])
    return items ? { kind: 'list', value: items } : raw
  }
  const v = scalar(written)
  if (v === null) return raw
  if (list) return { kind: 'list', value: v.split(/^tags?$/i.test(key!) ? /[,\s]+/ : /\s*,\s*/).filter(Boolean) }
  if (/^\d{4}-\d{2}-\d{2}$/.test(written)) return { kind: 'date', value: written }
  if (/^(?:true|false)$/i.test(written)) return { kind: 'check', value: written.toLowerCase() === 'true' }
  return { kind: 'text', value: v }
}

export function fieldsOf(frontmatter: string): Field[] {
  return blocksOf(frontmatter).flatMap((b, from) => (b.key === null ? [] : [{ from, key: b.key, ...read(b) }]))
}

/** Words as YAML has to have them: in quotes only when they'd be read as something else. */
function quoted(s: string, inFlow = false) {
  const plain =
    !!s && s === s.trim() && !/^[-?:,[\]{}#&*!|>'"%@`]|: |:$| #|^(?:true|false|null|yes|no|on|off|~)$/i.test(s) && !(inFlow && /[,[\]{}]/.test(s))
  if (plain) return s
  if (!/["\\]/.test(s)) return `"${s}"`
  return s.includes("'") ? JSON.stringify(s) : `'${s}'`
}

function write({ key, value }: Field, was?: Block): string[] {
  if (typeof value === 'boolean') return [`${key}: ${value}`]
  if (typeof value === 'string') return [value ? `${key}: ${quoted(value)}` : `${key}:`]
  if (!value.length) return [`${key}: []`]
  // As it was written: in brackets, or a line each.
  if (was && /:\s+\[(?!\[)/.test(was.lines[0])) return [`${key}: [${value.map((v) => quoted(v, true)).join(', ')}]`]
  const indent = /^\s*/.exec(was?.lines[1] ?? '  ')![0]
  return [`${key}:`, ...value.map((v) => `${indent}- ${quoted(v)}`)]
}

/** What's wrong with these names, or null. */
export function badKey(fields: readonly Field[]): string | null {
  const seen = new Set<string>()
  for (const { key, from, kind } of fields) {
    // One from the note is as it is.
    if (from === null && !key.trim()) return 'Give each property a name'
    if (from === null && KEY.exec(`${key.trim()}:`)?.[1] !== key.trim()) return `“${key.trim()}” can’t be a property’s name`
    if (seen.has(key.trim().toLowerCase()) && (from === null || kind !== 'raw')) return `“${key.trim()}” is there twice`
    seen.add(key.trim().toLowerCase())
  }
  return null
}

/** The frontmatter with the fields as they are now: one that's gone is taken out, a new one goes last. */
export function withFields(frontmatter: string, fields: readonly Field[]): string {
  const blocks = blocksOf(frontmatter)
  const now = new Map(fields.flatMap((f) => (f.from === null ? [] : [[f.from, f] as const])))
  const lines = blocks.flatMap((b, i) => {
    if (b.key === null) return b.lines
    const f = now.get(i)
    if (!f) return []
    const was = read(b)
    return f.kind === 'raw' || JSON.stringify(f.value) === JSON.stringify(was.value) ? b.lines : write(f, b)
  })
  for (const f of fields) if (f.from === null) lines.push(...write({ ...f, key: f.key.trim() }))
  return lines.join('\n')
}

/** What changes in the note's text for these fields; null for nothing. Without any left, its frontmatter goes. */
export function fieldsChange(note: string, fields: readonly Field[]): { from: number; to: number; insert: string } | null {
  const { frontmatter, content } = splitFrontmatter(note)
  const next = withFields(frontmatter ?? '', fields)
  if (next === (frontmatter ?? '')) return null
  return { from: 0, to: note.length - content.length, insert: next.trim() ? `---\n${next}\n---\n` : '' }
}
