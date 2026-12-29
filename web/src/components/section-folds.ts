// The ⌄ at the end of a note's `## To do` and `## Done` headings: folds the to-dos under it away, with how
// many there are. Only on screen, and in every note alike (lib/section-folds.ts). Only the to-dos: a line
// added under them, as a capture is, still shows. The section the cursor is in is open meanwhile.
import { StateEffect, StateField } from '@codemirror/state'
import type { EditorState, Range } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, WidgetType } from '@codemirror/view'
import type { DecorationSet } from '@codemirror/view'
import { foldedSections, onSectionFolds, toggleSection } from '#/lib/section-folds'
import { todoSections } from '#/lib/tidy-todos'
import type { TodoSection } from '#/lib/tidy-todos'
import { newElement } from '#/lib/new-element'

type Fold = { kind: TodoSection['kind']; count: number; from: number; to: number; folded: boolean }
type Folds = { all: Fold[]; marks: DecorationSet; hidden: DecorationSet }

const changed = StateEffect.define<null>()

class FoldButton extends WidgetType {
  constructor(
    readonly kind: Fold['kind'],
    readonly folded: boolean,
    readonly count: number,
  ) {
    super()
  }
  eq(o: FoldButton) {
    return o.kind === this.kind && o.folded === this.folded && o.count === this.count
  }
  toDOM() {
    const el = newElement('span')
    el.className = `cm-fold${this.folded ? ' cm-fold-closed' : ''}`
    el.dataset.fold = this.kind
    el.setAttribute('role', 'button')
    el.setAttribute('aria-expanded', String(!this.folded))
    el.setAttribute('aria-label', `${this.folded ? 'Show' : 'Hide'} ${this.kind === 'done' ? 'what’s done' : 'the to-dos'} (${this.count})`)
    if (this.folded) el.append(String(this.count))
    const arrow = el.appendChild(newElement('span'))
    arrow.className = 'cm-fold-arrow'
    return el
  }
  ignoreEvent() {
    return false // the mousedown handler below
  }
}

const cursorIn = (state: EditorState, from: number, to: number) =>
  state.selection.ranges.some((r) => [r.anchor, r.head].some((p) => p > from && p <= to))

function build(state: EditorState): Folds {
  const { doc } = state
  const all = todoSections(doc.toString().split('\n')).map((s): Fold => {
    const from = doc.line(s.heading + 1).to
    const to = doc.line(s.end).to
    return { kind: s.kind, count: s.count, from, to, folded: foldedSections().has(s.kind) && !cursorIn(state, from, to) }
  })
  const marks: Range<Decoration>[] = []
  const hidden: Range<Decoration>[] = []
  for (const f of all) {
    marks.push(Decoration.widget({ widget: new FoldButton(f.kind, f.folded, f.count), side: 2 }).range(f.from))
    if (f.folded) hidden.push(Decoration.replace({}).range(f.from, f.to))
  }
  return { all, marks: Decoration.set(marks, true), hidden: Decoration.set(hidden, true) }
}

const field = StateField.define<Folds>({
  create: build,
  update: (v, tr) => (tr.docChanged || tr.selection || tr.effects.some((e) => e.is(changed)) ? build(tr.state) : v),
  provide: (f) => [
    EditorView.decorations.from(f, (v) => v.marks),
    EditorView.decorations.from(f, (v) => v.hidden),
    EditorView.atomicRanges.of((view) => view.state.field(f).hidden),
  ],
})

/** Where the cursor can go without opening a folded section: `pos`, or its heading's end. */
export const outsideFolds = (state: EditorState, pos: number) =>
  state.field(field).all.find((f) => f.folded && pos > f.from && pos <= f.to)?.from ?? pos

/** Whether `pos` is folded away. */
export const isFolded = (state: EditorState, pos: number) => outsideFolds(state, pos) !== pos

export const sectionFolds = [
  field,
  // Folded in one editor (a channel shows many), folded in all.
  ViewPlugin.define((view) => ({ destroy: onSectionFolds(() => view.dispatch({ effects: changed.of(null) })) })),
  EditorView.domEventHandlers({
    mousedown: (e, view) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('.cm-fold')
      if (!el || e.button !== 0) return false
      e.preventDefault()
      const f = view.state.field(field).all.find((x) => x.kind === el.dataset.fold && x.from === view.posAtDOM(el))
      if (!f) return true
      // The cursor out of what's folded, which would hold it open. One held open is folded already.
      if (cursorIn(view.state, f.from, f.to)) view.dispatch({ selection: { anchor: f.from } })
      if (f.folded || !foldedSections().has(f.kind)) toggleSection(f.kind)
      return true
    },
  }),
]
