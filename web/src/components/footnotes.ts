// Footnotes in the note editor (note-marks.ts reads them): their numbers, the same a post would give them (server/markdown.server.ts
// draw), and going from one to its words and back.
import { syntaxTree } from '@codemirror/language'
import type { EditorState } from '@codemirror/state'
import { WidgetType } from '@codemirror/view'
import { FOOTNOTE, FOOTNOTE_WORDS, footnoteKey } from '#/lib/footnotes'
import { newElement } from '#/lib/new-element'

type Numbers = {
  /** By where each is in the text: named, in the line (^[…]), or its words. */
  at: Map<number, number>
  /** By number: where it's first named, and where its words are. */
  named: Map<number, number>
  words: Map<number, number>
}
const NONE: Numbers = { at: new Map(), named: new Map(), words: new Map() }
const known = new WeakMap<object, Numbers>()

export function footnotesOf(state: EditorState): Numbers {
  const tree = syntaxTree(state)
  let found = known.get(tree)
  if (!found) known.set(tree, (found = number(state, tree)))
  return found
}

function number(state: EditorState, tree: ReturnType<typeof syntaxTree>): Numbers {
  const text = state.doc.toString()
  if (!text.includes('[^') && !text.includes('^[')) return NONE
  // What names them, by the footnote it's in ('' in the text itself).
  const names = new Map<string, { pos: number; key: string }[]>()
  const words = new Map<string, number>()
  const inside = ['']
  const name = (pos: number, key: string) => {
    const of = inside[inside.length - 1]
    names.set(of, [...(names.get(of) ?? []), { pos, key }])
  }
  tree.iterate({
    enter: (n) => {
      if (n.name === 'Footnote') name(n.from, footnoteKey(FOOTNOTE.exec(text.slice(n.from, n.to))![1]))
      else if (n.name === 'InlineFootnote') {
        name(n.from, ` ${n.from}`)
        inside.push(` ${n.from}`)
      } else if (n.name === 'FootnoteWords') {
        const key = footnoteKey(FOOTNOTE_WORDS.exec(text.slice(n.from, n.from + 210))![1])
        // A second by the same name is only text.
        if (!words.has(key)) words.set(key, n.from)
        inside.push(key)
      }
    },
    leave: (n) => void (/^(?:InlineFootnote|FootnoteWords)$/.test(n.name) && inside.pop()),
  })
  const out: Numbers = { at: new Map(), named: new Map(), words: new Map() }
  const order: string[] = []
  const add = (key: string) => {
    order.push(key)
    const pos = words.get(key)
    if (pos === undefined) return
    out.at.set(pos, order.length)
    out.words.set(order.length, pos)
  }
  const read = (of: string) => {
    for (const { pos, key } of names.get(of) ?? []) {
      if (!key.startsWith(' ') && !words.has(key)) continue
      if (!order.includes(key)) add(key)
      const n = order.indexOf(key) + 1
      out.at.set(pos, n)
      if (!out.named.has(n)) out.named.set(n, pos)
    }
  }
  let done = 0
  const rest = () => {
    for (; done < order.length; done++) read(order[done])
  }
  read('')
  rest()
  for (const key of words.keys()) {
    if (order.includes(key)) continue
    add(key)
    rest()
  }
  return out
}

/** Its number, in place of `[^name]`, `[^name]:` or the start of `^[…]`. */
export class FootnoteNumber extends WidgetType {
  constructor(
    readonly n: number,
    readonly kind: 'ref' | 'words' | 'inline',
  ) {
    super()
  }
  eq(other: FootnoteNumber) {
    return other.n === this.n && other.kind === this.kind
  }
  toDOM() {
    const el = newElement('span')
    el.className = `cm-footnote cm-footnote-${this.kind}`
    el.dataset.footnote = String(this.n)
    if (this.kind !== 'inline') el.setAttribute('role', 'button')
    el.setAttribute('aria-label', this.kind === 'words' ? `Footnote ${this.n}, back to the text` : `Footnote ${this.n}`)
    el.textContent = this.kind === 'words' ? `${this.n}.` : String(this.n)
    return el
  }
  ignoreEvent() {
    return false
  }
}

/** Where a press on a number goes: from the text to its words, or back. Null if it isn't on one. */
export function footnotePressed(state: EditorState, target: Element | null): number | null {
  const el = target?.closest?.<HTMLElement>('.cm-footnote-ref, .cm-footnote-words')
  if (!el) return null
  const { named, words } = footnotesOf(state)
  return (el.classList.contains('cm-footnote-ref') ? words : named).get(Number(el.dataset.footnote)) ?? null
}
