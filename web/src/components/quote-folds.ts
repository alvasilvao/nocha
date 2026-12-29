// A long quote in a post being edited where it is (the Journal: PostEditor.tsx): its first three lines, then where
// it's from with "Show more"; a click on them goes there (link-press.ts). Only on screen: the file has all of it. Open while the cursor is in it.
import { StateEffect, StateField } from '@codemirror/state'
import type { EditorState, Range } from '@codemirror/state'
import { Decoration, EditorView, WidgetType } from '@codemirror/view'
import type { DecorationSet } from '@codemirror/view'
import { quoteSource } from '#/lib/quote'
import { longQuotes, quoteText } from '#/lib/long-quotes'
import { newElement } from '#/lib/new-element'

type Quote = { from: number; to: number; end: number; source: boolean; open: boolean }
type Folds = { all: Quote[]; opened: number[]; marks: DecorationSet; hidden: DecorationSet }

/** Opens or closes the quote that starts here. */
const toggle = StateEffect.define<number>()

const moreButton = (open: boolean) => {
  const el = newElement('span')
  el.className = 'cm-quote-more'
  el.setAttribute('role', 'button')
  el.setAttribute('aria-expanded', String(open))
  el.textContent = open ? 'Show less' : 'Show more'
  return el
}

class Preview extends WidgetType {
  constructor(
    readonly text: string,
    /** No line of its own says where it's from: the button is here. */
    readonly button: boolean,
    readonly from: string | null,
  ) {
    super()
  }
  eq(o: Preview) {
    return o.text === this.text && o.button === this.button && o.from === this.from
  }
  toDOM() {
    const box = newElement('div')
    box.className = 'cm-quote-fold'
    if (this.from) box.dataset.quoteFrom = this.from
    const text = box.appendChild(newElement('div'))
    text.className = 'cm-quote-fold-text'
    text.textContent = this.text
    if (this.button) box.append(moreButton(false))
    return box
  }
  ignoreEvent() {
    return false // the mousedown handler below
  }
}

class More extends WidgetType {
  constructor(readonly open: boolean) {
    super()
  }
  eq(o: More) {
    return o.open === this.open
  }
  toDOM() {
    return moreButton(this.open)
  }
  ignoreEvent() {
    return false
  }
}

// Past its start: an editor's cursor is at 0 before it's ever placed.
const cursorIn = (state: EditorState, from: number, to: number) => state.selection.ranges.some((r) => r.to > from && r.from <= to)

function build(state: EditorState, opened: number[]): Folds {
  const { doc } = state
  const lines = doc.toString().split('\n')
  const marks: Range<Decoration>[] = []
  const hidden: Range<Decoration>[] = []
  const all = longQuotes(lines).map((q): Quote => {
    const from = doc.line(q.start + 1).from
    const to = doc.line(q.bodyEnd).to
    const end = doc.line(q.end).to
    const open = opened.includes(from) || cursorIn(state, from, to)
    const source = q.end > q.bodyEnd
    if (!open) hidden.push(Decoration.replace({ widget: new Preview(quoteText(lines.slice(q.start, q.bodyEnd)), !source, source ? quoteSource(lines[q.end - 1]) : null), block: true }).range(from, to))
    if (open || source) marks.push(Decoration.widget({ widget: new More(open), side: 1 }).range(end))
    return { from, to, end, source, open }
  })
  return { all, opened, marks: Decoration.set(marks, true), hidden: Decoration.set(hidden, true) }
}

const field = StateField.define<Folds>({
  create: (state) => build(state, []),
  update: (v, tr) => {
    let opened = tr.docChanged ? v.opened.map((p) => tr.changes.mapPos(p, -1)) : v.opened
    for (const e of tr.effects) if (e.is(toggle)) opened = opened.includes(e.value) ? opened.filter((p) => p !== e.value) : [...opened, e.value]
    return tr.docChanged || tr.selection || opened !== v.opened ? build(tr.state, opened) : v
  },
  provide: (f) => [
    EditorView.decorations.from(f, (v) => v.marks),
    EditorView.decorations.from(f, (v) => v.hidden),
    EditorView.atomicRanges.of((view) => view.state.field(f).hidden),
  ],
})

/** Whether `pos` is in a quote that shows only its start. */
export const inFoldedQuote = (state: EditorState, pos: number) => !!state.field(field, false)?.all.some((q) => !q.open && pos >= q.from && pos <= q.to)

export const quoteFolds = [
  field,
  EditorView.domEventHandlers({
    mousedown: (e, view) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('.cm-quote-fold, .cm-quote-more')
      if (!el || e.button !== 0) return false
      e.preventDefault()
      const pos = view.posAtDOM(el)
      const f = view.state.field(field)
      const q = f.all.find((x) => pos >= x.from && pos <= x.end)
      if (!q) return true
      const by = f.opened.includes(q.from)
      // Closed: the cursor out of it, which would hold it open.
      if (q.open && cursorIn(view.state, q.from, q.to)) view.dispatch({ selection: { anchor: q.from }, effects: by ? toggle.of(q.from) : [] })
      else view.dispatch({ effects: toggle.of(q.from) })
      return true
    },
  }),
]
