// Quotes in the note editor: a line holding only `![[Note#^id]]` (or `![[Note#Heading]]`, `![[Note]]`:
// lib/blocks.ts) is drawn as the card a post shows (markdown.server.ts embed): the quoted text as it is
// now, under a link to its note. On the cursor's line it's the text, to edit it. Tapping the card
// opens the note at what's quoted, its links as anywhere else (hooks/use-open-note.ts); the arrow keys go into it.
// So are a table and a callout (lib/drawn-blocks.ts), as they are: the cursor in one, by a press or the arrow keys, shows its markdown.
// The HTML comes from the server (getEmbeds; those in a note when it's read come with it, drawn-blocks.server.ts), which NoteEditor fetches and passes in with
// setEmbeds: when one is added or written in, and again when any note changes (the notes tree's version).
import { Prec, StateEffect, StateField } from '@codemirror/state'
import type { EditorState, Range, Text } from '@codemirror/state'
import { Decoration, EditorView, WidgetType, keymap } from '@codemirror/view'
import type { DecorationSet } from '@codemirror/view'
import { lineEmbed } from '#/lib/blocks'
import { drawnBlocks, rowCells } from '#/lib/drawn-blocks'
import { newElement } from '#/lib/new-element'

/** The cards' HTML, by target (the text inside `![[…]]`), or a block's by its markdown. */
export const setEmbeds = StateEffect.define<Map<string, string>>()

class EmbedWidget extends WidgetType {
  constructor(
    readonly target: string,
    readonly html: string,
  ) {
    super()
  }
  eq(other: EmbedWidget) {
    return other.target === this.target && other.html === this.html
  }
  toDOM() {
    const el = newElement('div')
    el.className = 'md cm-embed'
    // Made by the server's markdown renderer, which shows raw HTML as text (as for every post).
    el.innerHTML = this.html
    return el
  }
  // A link inside opens, a footnote's number goes to its words (the page's click handler); a press anywhere else is link-press.ts's.
  ignoreEvent(e: Event) {
    return !!(e.target as Element | null)?.closest?.('a, button')
  }
}

/** A table or a callout, as a post shows it. A press in it puts the cursor there, which shows its markdown. */
class BlockWidget extends WidgetType {
  constructor(readonly html: string) {
    super()
  }
  eq(other: BlockWidget) {
    return other.html === this.html
  }
  toDOM(view: EditorView) {
    const el = newElement('div')
    el.className = 'md cm-drawn'
    el.innerHTML = this.html
    // A folded callout opened or closed: the lines under it move.
    el.addEventListener('toggle', () => view.requestMeasure(), true)
    return el
  }
  ignoreEvent(e: Event) {
    return !!(e.target as Element | null)?.closest?.(OWN_PRESS)
  }
}
/** What keeps its own click in one: a link, a folded callout's title, a quote that opens where it's from. */
const OWN_PRESS = 'a, button, summary, .quote-from, .embed:not(.embed-missing)'

type Card = { start: number; end: number; key: string; block: boolean }

/** What's drawn in a text: quotes of other notes, tables and callouts. */
function cardsIn(doc: Text): Card[] {
  const lines = doc.toString().split('\n')
  const out: Card[] = drawnBlocks(lines).map((b) => ({ start: b.start, end: b.end, key: b.md, block: true }))
  lines.forEach((text, i) => {
    const key = lineEmbed(text)
    if (key) out.push({ start: i + 1, end: i + 1, key, block: false })
  })
  return out.sort((a, b) => a.start - b.start)
}

type Drawn = {
  html: Map<string, string>
  /** Written in, ever: until then the cursor is at the start only because it has to be somewhere. */
  touched: boolean
  all: Card[]
  /** Not under the cursor, and not drawn yet. */
  missing: string[]
  decos: DecorationSet
}

const focused = StateEffect.define()

function build(state: EditorState, html: Map<string, string>, touched: boolean, all: Card[]): Drawn {
  const { doc } = state
  const at = state.selection.ranges.map((r) => [doc.lineAt(r.from).number, doc.lineAt(r.to).number])
  const decos: Range<Decoration>[] = []
  const missing = new Set<string>()
  for (const c of all) {
    if ((touched || !c.block) && at.some(([a, b]) => a <= c.end && b >= c.start)) continue
    const h = html.get(c.key)
    if (h === undefined) missing.add(c.key)
    else if (h) decos.push(Decoration.replace({ widget: c.block ? new BlockWidget(h) : new EmbedWidget(c.key, h), block: true }).range(doc.line(c.start).from, doc.line(c.end).to))
  }
  return { html, touched, all, missing: [...missing], decos: Decoration.set(decos) }
}

const field = StateField.define<Drawn>({
  create: (state) => build(state, new Map(), false, cardsIn(state.doc)),
  update(v, tr) {
    let { html, touched } = v
    for (const e of tr.effects) {
      if (e.is(setEmbeds)) html = e.value
      if (e.is(focused)) touched = true
    }
    // Only read (a day in its thread): there's no cursor in it.
    touched = !tr.state.readOnly && (touched || tr.isUserEvent('select') || tr.isUserEvent('input') || tr.isUserEvent('delete'))
    if (html === v.html && touched === v.touched && !tr.docChanged && !tr.selection) return v
    return build(tr.state, html, touched, tr.docChanged ? cardsIn(tr.newDoc) : v.all)
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.decos),
})

/** The keys of everything drawn in it, each once; `missing`: only what isn't drawn yet, nor being written in. */
export const cardKeys = (state: EditorState, missing = false) => (missing ? state.field(field).missing : [...new Set(state.field(field).all.map((c) => c.key))])

/** Where in the markdown a press in a drawn block is: the end of the cell, or of about the line. */
function pressedAt(view: EditorView, el: HTMLElement, e: MouseEvent) {
  const { doc } = view.state
  const first = doc.lineAt(view.posAtDOM(el)).number
  const block = view.state.field(field).all.find((c) => c.block && c.start === first)
  if (!block) return null
  const cell = (e.target as Element).closest<HTMLTableCellElement>('th, td')
  const table = cell?.closest('table')
  if (cell && table && !cell.closest('.callout')) {
    const row = [...table.rows].indexOf(cell.parentElement as HTMLTableRowElement)
    const line = doc.line(Math.min(block.end, block.start + (row > 0 ? row + 1 : 0)))
    const at = rowCells(line.text)[cell.cellIndex]
    return at ? line.from + at.from + line.text.slice(at.from, at.to).trimEnd().length : line.to
  }
  const box = el.getBoundingClientRect()
  const down = box.height ? (e.clientY - box.top) / box.height : 0
  return doc.line(Math.min(block.end, block.start + Math.max(0, Math.floor(down * (block.end - block.start + 1))))).to
}

/** Up or down into one, at its nearest line: the editor's own keys go over it. */
const into = (forward: boolean) => (view: EditorView) => {
  const { state } = view
  const { main, ranges } = state.selection
  if (ranges.length > 1 || !main.empty || state.readOnly) return false
  const next = view.moveVertically(main, forward).head
  let to: number | null = null
  state.field(field).decos.between(Math.min(main.head, next), Math.max(main.head, next), (a, b) => {
    if (main.head >= a && main.head <= b) return
    if (forward) to ??= a
    else to = state.doc.lineAt(b).from
  })
  if (to === null) return false
  view.dispatch({ selection: { anchor: to }, scrollIntoView: true, userEvent: 'select' })
  return true
}

/** Draws what it has the HTML of; goes by the selection, like the hidden empty items. */
export const embedCards = [
  field,
  // Before the editor's own; the suggestion list's still come first.
  Prec.high(keymap.of([{ key: 'ArrowUp', run: into(false) }, { key: 'ArrowDown', run: into(true) }])),
  EditorView.focusChangeEffect.of((state, focusing) => (focusing && !state.field(field).touched ? focused.of(null) : null)),
  EditorView.domEventHandlers({
    mousedown: (e, view) => {
      const el = (e.target as Element).closest<HTMLElement>('.cm-drawn')
      if (!el || e.button !== 0 || view.state.readOnly || (e.target as Element).closest(OWN_PRESS)) return false
      const at = pressedAt(view, el, e)
      if (at === null) return false
      e.preventDefault()
      view.focus()
      view.dispatch({ selection: { anchor: at }, userEvent: 'select.pointer' })
      return true
    },
  }),
]
