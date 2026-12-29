// @vitest-environment happy-dom
// A table, a callout, a code block and a rule in the note editor: drawn as in a post, their markdown with the cursor in them.
import './ui'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, describe, expect, it } from 'vitest'
import { cardKeys, embedCards, setEmbeds } from '#/components/embeds'
import { livePreview } from '#/components/live-preview'
import { cardMarkdown, drawnBlocks, rowCells } from '#/lib/drawn-blocks'
import { drawnOf } from '#/server/drawn-blocks.server'
import { renderMarkdown } from '#/server/markdown.server'

const TABLE = '| Day | Plan |\n|---|---|\n| Mon | Run |\n| Tue | Swim \\| rest |'
const CALLOUT = '> [!tip] Water\n> Bring two bottles.'
const found = (md: string) => drawnBlocks(md.split('\n')).map((b) => b.md)

describe('drawnBlocks', () => {
  it('tables and callouts, and where they are', () => {
    expect(drawnBlocks(`Hi\n\n${TABLE}\n\n${CALLOUT}\n`.split('\n'))).toEqual([
      { start: 3, end: 6, md: TABLE },
      { start: 8, end: 9, md: CALLOUT },
    ])
  })
  it('not in code, the frontmatter, a plain quote, or without its line of dashes', () => {
    for (const md of [`\`\`\`\n${TABLE}\n\`\`\``, `---\na: |\n---\nx`, '> a | b\n> c', '| a | b |\n| c | d |', 'a | b\n---', '- a | b\n|---|---|']) expect(found(md), md).toEqual([])
  })
  it('what it finds is what a post draws as one', () => {
    for (const md of [TABLE, 'Day | Plan\n--- | :-:\nMon | Run', '| One |\n|---|', `${TABLE}\nmore words`]) {
      expect(found(md), md).toEqual([md])
      expect(renderMarkdown(md).match(/<table/g), md).toHaveLength(1)
      expect(renderMarkdown(md).replace(/<\/?div[^>]*>/g, '').trim(), md).toMatch(/^<table[\s\S]*<\/table>$/)
    }
    expect(renderMarkdown(CALLOUT)).toContain('callout')
  })
  it('a row’s cells', () => {
    const cells = (l: string) => rowCells(l).map((c) => l.slice(c.from, c.to).trim())
    expect(cells('| Tue | Swim \\| rest |')).toEqual(['Tue', 'Swim \\| rest'])
    expect(cells('Mon | Run')).toEqual(['Mon', 'Run'])
    expect(cells('| a | |')).toEqual(['a', ''])
  })
  it('asks for a block as it is, a quote of a note as an embed', () => {
    expect([TABLE, '> [!note]', 'Trips#Tour'].map(cardMarkdown)).toEqual([TABLE, '> [!note]', '![[Trips#Tour]]'])
  })
})

const views: EditorView[] = []
afterEach(() => views.splice(0).forEach((v) => v.destroy()))
const open = (doc: string) => {
  const v = new EditorView({ parent: document.body, state: EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage }), livePreview([], () => null), embedCards] }) })
  views.push(v)
  v.dispatch({ effects: setEmbeds.of(new Map(Object.entries(drawnOf(doc) ?? {}))) })
  return v
}
const press = (el: Element) => el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }))

describe('in the editor', () => {
  it('drawn as in a post, also at the very start until it’s written in', () => {
    const v = open(`${TABLE}\n\nend`)
    expect(v.dom.querySelector('.cm-drawn')!.innerHTML).toBe(renderMarkdown(TABLE))
  })
  it('a press in a cell puts the cursor at its end, and shows the markdown', () => {
    const doc = `Hi\n\n${TABLE}\n\nend`
    const v = open(doc)
    press(v.dom.querySelectorAll('td')[3])
    expect(doc.slice(0, v.state.selection.main.head)).toMatch(/Swim \\\| rest$/)
    expect(v.dom.querySelector('.cm-drawn')).toBeNull()
    expect(v.state.doc.toString()).toBe(doc)
  })
  it('written in, it’s asked for again once the cursor is out', () => {
    const doc = `Hi\n\n${CALLOUT}\n\nend`
    const v = open(doc)
    const end = doc.indexOf('bottles.') + 8
    v.dispatch({ selection: { anchor: end }, changes: { from: end, insert: '!' }, userEvent: 'input.type' })
    expect(cardKeys(v.state, true)).toEqual([])
    v.dispatch({ selection: { anchor: 0 } })
    expect(cardKeys(v.state, true)).toEqual([`${CALLOUT}!`])
  })
  it('code in a box and a rule, their marks only with the cursor there', () => {
    const doc = 'Hi\n\n```js\nlet a = 1\n\nlet b\n```\n\n---\n\nend'
    const v = open(doc)
    const texts = (c: string) => [...v.dom.querySelectorAll(c)].map((l) => l.textContent)
    expect(texts('.cm-code-line')).toEqual(['', 'let a = 1', '', 'let b', ''])
    expect(texts('.cm-rule')).toEqual([''])
    // Written in (happy-dom's own focus runs the editor's listeners in the middle of an update).
    Object.defineProperty(v, 'hasFocus', { value: true })
    v.dispatch({ selection: { anchor: doc.indexOf('let b') } })
    expect(texts('.cm-code-line')[0]).toBe('```js')
    v.dispatch({ selection: { anchor: doc.indexOf('---') } })
    expect(texts('.cm-rule')).toEqual([])
  })
})

it('a quote and a picture come with the note, as the editor asks for them', () => {
  const drawn = drawnOf('Hi\n\n![[Gone#^k3f9a]]\n\n  ![[Gone#^k3f9a]]\nin a line ![[Other]]')!
  expect(Object.keys(drawn)).toEqual(['Gone#^k3f9a'])
  expect(drawn['Gone#^k3f9a']).toBe(renderMarkdown('![[Gone#^k3f9a]]'))
  expect(drawnOf('in a line ![[Other]]')).toBeUndefined()
})
