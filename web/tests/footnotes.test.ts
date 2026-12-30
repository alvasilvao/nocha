// @vitest-environment happy-dom
// Footnotes (lib/footnotes.ts): the same numbers in the editor and in rendered text.
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { expect, it } from 'vitest'
import { footnotePressed } from '#/components/footnotes'
import { livePreview } from '#/components/live-preview'
import { noteLook } from '#/components/note-look'
import { goToFootnote } from '#/hooks/use-open-note'
import { links, preview, renderMarkdown } from '#/server/markdown.server'
import { plainLine } from '#/server/notes-text.server'

const editor = (doc: string) => new EditorView({ parent: document.body, state: EditorState.create({ doc: doc + '\n\nend', selection: { anchor: doc.length + 3 }, extensions: [noteLook({ live: livePreview([], () => null) })] }) })
const rendered = (md: string) => {
  const el = document.createElement('div')
  el.className = 'md'
  el.innerHTML = renderMarkdown(md).replace(/<br>/g, '<br> ')
  return el
}
const texts = (el: Element, of: string) => [...el.querySelectorAll(of)].map((x) => x.textContent.replace(/\s+/g, ' ').trim())
/** The numbers in the text, and each footnote's words by its number. */
const both = (md: string) => {
  const r = rendered(md)
  const notes = texts(r, '.footnotes > li').map((t) => t.replace(/ ?↩$/, ''))
  for (const el of r.querySelectorAll('.footnotes')) el.remove()
  const refs = texts(r, '.footnote')
  const e = editor(md)
  expect(texts(e.dom, '.cm-line:not(.cm-footnote-line) :is(.cm-footnote-ref, .cm-footnote-inline)'), md).toEqual(refs)
  e.destroy()
  return { refs, notes }
}

it('are numbered as the text names them', () => {
  expect(both('one[^b] two[^a] again[^B]\n\n[^a]: words a\n[^b]: words b')).toEqual({ refs: ['1', '2', '1'], notes: ['words b', 'words a'] })
  expect(both('one^[right here] two[^1]\n\n[^1]: word')).toEqual({ refs: ['1', '2'], notes: ['right here', 'word'] })
  expect(both('one[^1][^2]\n[^1]: see [^3]\n[^2]: two\n[^3]: three')).toEqual({ refs: ['1', '2'], notes: ['see 3', 'two', 'three'] })
})

it('keep all their words, and nothing after them', () => {
  expect(both('a[^1]\n\n[^1]: first\nsame\n\n    second\n\nafter').notes).toEqual(['first same second'])
  expect(both('a[^1]\n\n[^1]: first\n- a list').notes).toEqual(['first'])
  const r = rendered('a[^1]\n\n[^1]: first **bold** [[Boat]]\n\nafter')
  expect(texts(r, 'p').slice(0, 2)).toEqual(['a1', 'after'])
  expect(r.querySelector('.footnotes strong')?.textContent).toBe('bold')
  expect(r.querySelector('.footnotes a.wikilink')).toBeTruthy()
})

it('leave nothing out: one nothing names, two by the same name, one without words', () => {
  expect(both('text\n\n[^1]: alone')).toEqual({ refs: [], notes: ['alone'] })
  expect(rendered('a[^1]\n\n[^1]: first\n\n[^1]: second').textContent).toContain('[^1]: second')
  expect(both('a[^x]')).toEqual({ refs: [], notes: [] })
  expect(rendered('a[^x]').textContent.trim()).toBe('a[^x]')
})

it('aren’t in code, a link, or after a \\', () => {
  for (const no of ['`a[^1]`', '```\na[^1]\n```', '[^1](https://example.com)', 'a\\[^1]']) expect(both(`${no}\n\n[^1]: words`).refs, no).toEqual([])
  expect(rendered('x^[<img src=x onerror=alert(1)>]').querySelector('img')).toBeNull()
  expect(links('a[^1]\n\n[^1]: from [The Guardian story](https://example.com/a)')).toEqual([{ url: 'https://example.com/a', title: 'The Guardian story' }])
})

it('a press goes to its words and back', () => {
  const md = 'one[^a]\n\ntwo[^b]\n\n[^b]: b\n[^a]: a'
  const e = editor(md)
  expect(footnotePressed(e.state, e.dom.querySelector('.cm-footnote-ref[data-footnote="2"]'))).toBe(md.indexOf('[^b]: b'))
  expect(footnotePressed(e.state, e.dom.querySelector('.cm-footnote-words[data-footnote="1"]'))).toBe(3)
  expect(footnotePressed(e.state, e.dom.querySelector('.cm-line'))).toBeNull()
  e.destroy()
  const r = rendered(md)
  const li = r.querySelector<HTMLElement>('li[data-footnote="2"]')!
  li.scrollIntoView = () => {}
  goToFootnote(r.querySelector('button.footnote[data-footnote="2"]')!)
  expect(li.classList.contains('footnote-here')).toBe(true)
})

it('lists have the words without the marks', () => {
  expect(plainLine('a[^1] b^[c] d')).toBe('a b (c) d')
  expect(preview('The line[^1]\n\n[^1]: x')).toBe('The line')
})

it('takes no longer on a long text full of them, or of ones that don’t end', () => {
  for (const bit of ['a[^1] ', '^[a ', '[^1]: a\n', '[^1]: a\n\n', '[^', '^[[[a', 'a^[b] ']) {
    const started = performance.now()
    renderMarkdown(bit.repeat(8_000))
    expect(performance.now() - started, bit).toBeLessThan(3000)
  }
})
