// A note's frontmatter in the editor, as in Obsidian: not markdown (its `---` would draw as a rule and
// the line above the closing one as a heading) but a few quiet properties, tags as pills. A tap opens them
// as fields (PropertiesSheet.tsx); the cursor moving into it shows the file's own lines, small and grey, to edit them.
import { unmarked } from '#/lib/note-links'
import { StateEffect, StateField } from '@codemirror/state'
import type { EditorState, Range, Text } from '@codemirror/state'
import { Decoration, EditorView, WidgetType } from '@codemirror/view'
import type { DecorationSet } from '@codemirror/view'
import { properties } from '#/lib/properties'
import { cleanTag } from '#/lib/tags'
import { newElement } from '#/lib/new-element'

/** Where the frontmatter's closing `---` ends, or 0 if the note has none. */
export function frontmatterEnd(doc: Text) {
  if (doc.lines < 2 || doc.line(1).text !== '---') return 0
  for (let n = 2; n <= doc.lines; n++) if (doc.line(n).text === '---') return doc.line(n).to
  return 0
}

/** Opens the properties as fields: NoteEditor does. */
export const editProperties = StateEffect.define<null>()

class PropertiesWidget extends WidgetType {
  constructor(readonly source: string) {
    super()
  }
  eq(other: PropertiesWidget) {
    return other.source === this.source
  }
  toDOM(view: EditorView) {
    const el = newElement('div')
    el.className = 'cm-properties'
    el.title = 'Edit properties'
    const span = (parent: HTMLElement, className: string, text: string) => {
      const s = parent.appendChild(newElement('span'))
      s.className = className
      s.textContent = text
      return s
    }
    for (const { key, values } of properties(this.source.split('\n').slice(1, -1))) {
      const row = el.appendChild(newElement('div'))
      row.className = 'cm-property'
      const isTags = /^tags?$/i.test(key)
      if (!isTags) span(row, 'cm-property-key', key)
      values.forEach((value, i) => {
        const tag = isTags ? cleanTag(value) : null
        if (tag) span(row, 'cm-tag', `#${tag}`).dataset.tag = tag
        else if (/^https?:\/\/\S+$/i.test(value)) {
          // An address: a real link, so the browser's own menu has it too; a click is the editor's.
          const a = row.appendChild(newElement('a'))
          a.className = 'cm-mdlink'
          a.textContent = a.href = a.title = a.dataset.href = value
          a.target = '_blank'
          a.rel = 'noopener noreferrer'
        } else {
          const v = span(row, '', '')
          // [[Links]] in a value stay links.
          value.split(/(\[\[[^\]]+\]\])/).forEach((part) => {
            const link = /^\[\[([^\]]+)\]\]$/.exec(part)
            if (link) {
              const el = span(v, 'cm-wikilink', link[1].split('|').pop()!)
              el.dataset.target = link[1]
              if (unmarked(link[1])) el.dataset.unmarked = ''
            }
            else if (part) v.append(part)
          })
          if (i < values.length - 1) v.append(',')
        }
      })
    }
    el.addEventListener('mousedown', (e) => {
      e.preventDefault()
    })
    el.addEventListener('click', (e) => {
      if (!(e.target as HTMLElement).closest('.cm-tag, .cm-wikilink, .cm-mdlink')) view.dispatch({ effects: editProperties.of(null) })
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
