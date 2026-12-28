// Quotes in the note editor: a line holding only `![[Note#^id]]` (or `![[Note#Heading]]`, `![[Note]]`:
// lib/blocks.ts) is drawn as the card a post shows (markdown.server.ts embed): the quoted text as it is
// now, under a link to its note. On the cursor's line it's the text, to edit it. Tapping the card
// opens the note at what's quoted, its links as anywhere else (hooks/use-open-note.ts); the arrow keys go into it.
// The cards' HTML comes from the server (getEmbeds), which NoteEditor fetches and passes in with
// setEmbeds: when a quote is added, and again when any note changes (the notes tree's version).
import { StateEffect, StateField } from '@codemirror/state'
import type { EditorState, Range, Text } from '@codemirror/state'
import { Decoration, EditorView, WidgetType } from '@codemirror/view'
import type { DecorationSet } from '@codemirror/view'
import { lineEmbed } from '#/lib/blocks'

/** The cards' HTML, by target (the text inside `![[…]]`). */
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
    const el = document.createElement('div')
    el.className = 'md cm-embed'
    // Made by the server's markdown renderer, which shows raw HTML as text (as for every post).
    el.innerHTML = this.html
    return el
  }
  // A link inside opens (the page's click handler); a press anywhere else is link-press.ts's.
  ignoreEvent(e: Event) {
    return !!(e.target as Element | null)?.closest?.('a')
  }
}

/** The targets of the quotes in a text, each once. */
export function embedTargets(doc: Text) {
  const out = new Set<string>()
  for (let n = 1; n <= doc.lines; n++) {
    const t = lineEmbed(doc.line(n).text)
    if (t) out.add(t)
  }
  return [...out]
}

function cards(state: EditorState, html: Map<string, string>) {
  if (html.size === 0) return Decoration.none
  const { doc } = state
  const selected = new Set<number>()
  for (const r of state.selection.ranges)
    for (let n = doc.lineAt(r.from).number; n <= doc.lineAt(r.to).number; n++) selected.add(n)
  const decos: Range<Decoration>[] = []
  for (let n = 1; n <= doc.lines; n++) {
    if (selected.has(n)) continue
    const line = doc.line(n)
    const target = lineEmbed(line.text)
    const h = target && html.get(target)
    if (h) decos.push(Decoration.replace({ widget: new EmbedWidget(target, h), block: true }).range(line.from, line.to))
  }
  return Decoration.set(decos)
}

/** Draws the quotes whose HTML it has; goes by the selection, like the hidden empty items. */
export const embedCards = StateField.define<{ html: Map<string, string>; decos: DecorationSet }>({
  create: () => ({ html: new Map(), decos: Decoration.none }),
  update(v, tr) {
    let html = v.html
    for (const e of tr.effects) if (e.is(setEmbeds)) html = e.value
    if (html === v.html && !tr.docChanged && !tr.selection) return v
    return { html, decos: cards(tr.state, html) }
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.decos),
})
