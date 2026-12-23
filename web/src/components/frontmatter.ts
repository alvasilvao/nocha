// A note's frontmatter in the editor, as in Obsidian: not markdown (its `---` would draw as a rule and
// the line above the closing one as a heading) but a few quiet properties, tags as pills. A tap, or the
// cursor moving into it, shows the file's own lines, small and grey, to edit them.
import { StateField } from '@codemirror/state'
import type { EditorState, Range, Text } from '@codemirror/state'
import { Decoration, EditorView, WidgetType } from '@codemirror/view'
import type { DecorationSet } from '@codemirror/view'
import { cleanTag } from '#/lib/tags'

/** Where the frontmatter's closing `---` ends, or 0 if the note has none. */
export function frontmatterEnd(doc: Text) {
  if (doc.lines < 2 || doc.line(1).text !== '---') return 0
  for (let n = 2; n <= doc.lines; n++) if (doc.line(n).text === '---') return doc.line(n).to
  return 0
}

type Property = { key: string; values: string[] }

/** `key: value`, `key: [a, b]` and `key:` with `- a` lines under it. Anything else stays with its key. */
export function properties(lines: string[]) {
  const out: Property[] = []
  const unquote = (s: string) => s.trim().replace(/^(["'])(.*)\1$/, '$2')
  for (const line of lines) {
    const m = /^([^\s#:-][^:]*):(?:\s+(.*))?$/.exec(line)
    if (m) {
      let value = (m[2] ?? '').trim()
      const list = /^\[(?!\[)(.*)\]$/.exec(value)
      if (list) value = list[1]
      const isTags = /^tags?$/i.test(m[1])
      const values = isTags ? value.split(/[,\s]+/) : list ? value.split(',') : [value]
      out.push({ key: m[1], values: values.map(unquote).filter(Boolean) })
    } else if (line.trim() && !line.startsWith('#')) {
      out.at(-1)?.values.push(unquote(line.trim().replace(/^-\s+/, '')))
    }
  }
  return out
}

class PropertiesWidget extends WidgetType {
  constructor(readonly source: string) {
    super()
  }
  eq(other: PropertiesWidget) {
    return other.source === this.source
  }
  toDOM(view: EditorView) {
    const el = document.createElement('div')
    el.className = 'cm-properties'
    el.title = 'Edit properties'
    const span = (parent: HTMLElement, className: string, text: string) => {
      const s = parent.appendChild(document.createElement('span'))
      s.className = className
      s.textContent = text
      return s
    }
    for (const { key, values } of properties(this.source.split('\n').slice(1, -1))) {
      const row = el.appendChild(document.createElement('div'))
      row.className = 'cm-property'
      const isTags = /^tags?$/i.test(key)
      if (!isTags) span(row, 'cm-property-key', key)
      values.forEach((value, i) => {
        const tag = isTags ? cleanTag(value) : null
        if (tag) span(row, 'cm-tag', `#${tag}`).dataset.tag = tag
        else {
          const v = span(row, '', '')
          // [[Links]] in a value stay links.
          value.split(/(\[\[[^\]]+\]\])/).forEach((part) => {
            const link = /^\[\[([^\]]+)\]\]$/.exec(part)
            if (link) span(v, 'cm-wikilink', link[1].split('|').pop()!).dataset.target = link[1]
            else if (part) v.append(part)
          })
          if (i < values.length - 1) v.append(',')
        }
      })
    }
    el.addEventListener('mousedown', (e) => {
      if ((e.target as HTMLElement).closest('.cm-tag, .cm-wikilink')) return e.preventDefault()
      e.preventDefault()
      view.dispatch({ selection: { anchor: frontmatterEnd(view.state.doc) - 4 } })
      view.focus()
    })
    return el
  }
  ignoreEvent(e: Event) {
    // Clicks on a tag or a link are the editor's (NoteEditor opens them).
    return e.type !== 'click'
  }
}

const rawLine = Decoration.line({ class: 'cm-frontmatter' })

function decorate(state: EditorState): DecorationSet {
  const end = frontmatterEnd(state.doc)
  if (!end) return Decoration.none
  const source = state.sliceDoc(0, end)
  const inside = state.selection.ranges.some((r) => r.from <= end)
  if (!inside && properties(source.split('\n').slice(1, -1)).length)
    return Decoration.set([Decoration.replace({ widget: new PropertiesWidget(source), block: true }).range(0, end)])
  const lines: Range<Decoration>[] = []
  for (let n = 1; n <= state.doc.lineAt(end).number; n++) lines.push(rawLine.range(state.doc.line(n).from))
  return Decoration.set(lines)
}

export const frontmatter = StateField.define<DecorationSet>({
  create: decorate,
  update: (v, tr) => (tr.docChanged || tr.selection ? decorate(tr.state) : v),
  provide: (f) => EditorView.decorations.from(f),
})
