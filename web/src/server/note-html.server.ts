// A note's text as the editor will draw it, sent with it: what's on the screen until the editor is here
// (components/NoteText.tsx), so nothing moves when it is. Not drawn a second way: the editor's own rules
// (components/live-preview.ts, embeds.ts, frontmatter.ts, the folds) say what's drawn, and this writes the elements
// CodeMirror makes of that, which needs a page. tests/note-html.test.tsx holds the two against each other.
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { ensureSyntaxTree, syntaxHighlighting } from '@codemirror/language'
import { EditorState, RangeSet } from '@codemirror/state'
import { Decoration, EditorView } from '@codemirror/view'
import type { DecorationSet, ViewPlugin, WidgetType } from '@codemirror/view'
import { parseHTML } from 'linkedom'
import { embedCards, setEmbeds } from '#/components/embeds'
import { frontmatter, frontmatterEnd } from '#/components/frontmatter'
import { livePreview } from '#/components/live-preview'
import { markdownLook } from '#/components/markdown-look'
import { quoteFolds } from '#/components/quote-folds'
import { sectionFolds } from '#/components/section-folds'
import { ymd } from '#/lib/dates'
import { escapeHtml } from '#/lib/html'
import { withDocument } from '#/lib/new-element'
import type { NoteRef } from '#/lib/note-links'
import type { FindPlace } from '#/lib/place-links'
import { drawnOf } from './drawn-blocks.server'
import { notesVersion, refresh } from './notes-index.server'
import { places } from './places.server'

/** Drawing takes longer the longer it is, and it's drawn again at each save: a longer note shows its markdown meanwhile. */
const MAX_CHARS = 200_000

type Attrs = Record<string, string>
type Look = { title?: string; shortQuotes?: boolean; notes: NoteRef[]; find: FindPlace; drawn?: Record<string, string> }

const { document } = parseHTML('<!doctype html><html><body></body></html>')

/** The note's state as the editor starts it (NoteEditor.tsx). */
function startState(body: string, { title, shortQuotes, notes, find, drawn }: Look) {
  let state = EditorState.create({
    doc: body,
    extensions: [
      frontmatter,
      markdown({ base: markdownLanguage }),
      syntaxHighlighting(markdownLook),
      livePreview(notes, find, undefined, title),
      embedCards,
      sectionFolds,
      shortQuotes ? quoteFolds : [],
    ],
  })
  // All of it parsed; the next state takes that in.
  ensureSyntaxTree(state, state.doc.length, 2000)
  const fm = frontmatterEnd(state.doc)
  state = state.update({
    effects: drawn ? setEmbeds.of(new Map(Object.entries(drawn))) : [],
    selection: fm ? { anchor: Math.min(fm + 1, state.doc.length) } : undefined,
  }).state
  return state
}

/** What draws in it, in the editor's order. A view plugin asks the view for the state and what's on the screen: all of it. */
function decorationsOf(state: EditorState): DecorationSet[] {
  const all = { from: 0, to: state.doc.length }
  const made = new Map<unknown, unknown>()
  const view = {
    state,
    hasFocus: false,
    viewport: all,
    visibleRanges: [all],
    plugin(p: ViewPlugin<never>) {
      // CodeMirror's own way to make one, not in its types.
      if (!made.has(p)) made.set(p, (p as unknown as { create: (v: unknown) => unknown }).create(view))
      return made.get(p)
    },
  }
  return state.facet(EditorView.decorations).map((d) => (typeof d === 'function' ? d(view as unknown as EditorView) : d))
}

class El {
  children: (El | string)[] = []
  constructor(
    readonly tag: string,
    readonly attrs: Attrs,
    readonly mark?: Decoration,
  ) {}
  /** Has a letter, or something drawn in place of one. */
  filled = false
  get last() {
    return this.children.at(-1)
  }
  html(): string {
    const attrs = Object.entries(this.attrs).map(([k, v]) => ` ${k}="${escapeHtml(v)}"`).join('')
    return `<${this.tag}${attrs}>${this.children.map((c) => (typeof c === 'string' ? c : c.html())).join('')}</${this.tag}>`
  }
}

const BUFFER = '<img class="cm-widgetBuffer" aria-hidden="true">'

const withAttrs = (to: Attrs, { class: cls, attributes }: { class?: string; attributes?: Attrs }) => {
  for (const [k, v] of Object.entries(attributes ?? {})) to[k] = (k === 'class' || k === 'style') && to[k] ? `${to[k]}${k === 'style' ? ';' : ' '}${v}` : v
  if (cls) to.class = to.class ? `${to.class} ${cls}` : cls
  return to
}

/** The lines, as CodeMirror's TileBuilder makes them. */
function drawLines(state: EditorState) {
  const { doc } = state
  const out: string[] = []
  let line: El | null = null
  let lineAttrs: Attrs | null = null
  // A widget just drawn, where a line of its own isn't needed after it; the one that waits for the room beside it.
  let covered = false
  let after: { parent: El; point: boolean; side: number } | null = null

  const startLine = () => {
    line = new El('div', lineAttrs ?? { class: 'cm-line' })
    covered = true
  }
  const flush = () => {
    if (after && !(after.point && after.side > 0)) after.parent.children.push(BUFFER)
    after = null
  }
  const endLine = () => {
    if (!line) return
    // One after its place in the text (a button) has no room beside it to put the cursor in: a <br> gives it.
    const lastIsWidget = after !== null && after.point && after.side > 0 && after.parent === line
    flush()
    if (!line.filled || lastIsWidget) line.children.push('<br>')
    out.push(line.html())
    line = null
  }
  const within = (marks: readonly Decoration[], open: number) => {
    let parent = line!
    for (let i = marks.length - 1; i >= 0; i--) {
      const last: El | string | undefined = parent.last
      if (open > 0 && last instanceof El && last.mark?.eq(marks[i])) {
        parent = last
        open--
        continue
      }
      const { tagName = 'span', ...spec } = marks[i].spec as { tagName?: string; class?: string; attributes?: Attrs }
      const el = new El(tagName, withAttrs({}, spec), marks[i])
      parent.children.push(el)
      parent = el
      open = 0
    }
    return parent
  }
  const widgetHtml = (widget: WidgetType | null, block: boolean) => {
    if (!widget) return block ? '<div contenteditable="false"></div>' : '<span contenteditable="false"></span>'
    // `view` is only for its presses.
    const el = widget.toDOM(undefined as unknown as EditorView)
    el.setAttribute('contenteditable', 'false')
    return el.outerHTML
  }

  RangeSet.spans(decorationsOf(state), 0, doc.length, {
    point(from, to, value, active, open) {
      const { spec, startSide, endSide } = value as Decoration & { startSide: number; endSide: number }
      // A line's own (Decoration.line): not something drawn in it.
      if (value.constructor === LINE) {
        lineAttrs = withAttrs(lineAttrs ?? { class: 'cm-line' }, spec)
        return
      }
      const widget = (value as unknown as { widget: WidgetType | null }).widget
      if (open > active.length) return
      const point = !(value as unknown as { isReplace: boolean }).isReplace
      if (spec.block) {
        if (startSide > 0 && !covered) startLine()
        endLine()
        out.push(widgetHtml(widget, true))
        covered = point ? startSide > 0 : endSide > 0
      } else {
        if (!line) startLine()
        const beside = after !== null && point && after.point && after.side > 0 === startSide > 0
        if (!beside) flush()
        const parent = within(active, open)
        if (!beside && !(point && startSide <= 0)) parent.children.push(BUFFER)
        parent.children.push(widgetHtml(widget, false))
        if (to > from) line!.filled = true
        after = { parent, point, side: startSide }
      }
      lineAttrs = null
    },
    span(from, to, active, open) {
      let first = true
      for (const part of doc.sliceString(from, to).split(/(\n)/)) {
        if (part === '\n') {
          if (!covered) startLine()
          endLine()
          covered = false
        } else if (part) {
          if (!line) startLine()
          flush()
          within(active, first ? open : active.length).children.push(escapeHtml(part))
          line!.filled = true
        } else continue
        first = false
        lineAttrs = null
      }
    },
  })
  if (!covered) startLine()
  endLine()
  return out.join('')
}
const LINE = Decoration.line({}).constructor

/** A note's text as the editor draws it when it opens. */
export function drawNote(body: string, look: Look) {
  const lines = withDocument(document, () => drawLines(startState(body, look)))
  return `<div class="cm-editor"><div class="cm-scroller"><div class="cm-content cm-lineWrapping">${lines}</div></div></div>`
}

/** Those drawn already, while no note, channel or folder changed, nor the day. */
let kept = { key: '', html: new Map<string, string>(), chars: 0 }
const MAX_KEPT_CHARS = 16_000_000

/** `title`: the name shown over it, which its first `# Title` doesn't say again. `shortQuotes`: as in a channel (NoteEditor.tsx). */
export function noteHtml(body: string, title: string, { shortQuotes = false } = {}) {
  if (body.length > MAX_CHARS) return undefined
  const { find, key } = places()
  const now = `${notesVersion()} ${key} ${ymd(new Date())}`
  if (kept.key !== now || kept.chars > MAX_KEPT_CHARS) kept = { key: now, html: new Map(), chars: 0 }
  const id = `${shortQuotes ? '+' : '-'}${title}\0${body}`
  let html = kept.html.get(id)
  if (html === undefined) {
    html = drawNote(body.replace(/\r\n?/g, '\n'), { title, shortQuotes, notes: [...refresh().values()], find, drawn: drawnOf(body) })
    kept.html.set(id, html)
    kept.chars += body.length + html.length
  }
  return html
}
