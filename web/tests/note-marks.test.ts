// @vitest-environment happy-dom
// ==Highlights== and %%comments%% (lib/marks.ts): the same words in the editor and in rendered text, and none of the marks in lists.
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { expect, it } from 'vitest'
import { livePreview } from '#/components/live-preview'
import { noteLook } from '#/components/note-look'
import { preview, renderMarkdown } from '#/server/markdown.server'
import { excerpt, plainLine } from '#/server/notes-text.server'
import { snippetOf } from '#/server/snippet.server'

const editor = (doc: string) => {
  const el = document.createElement('div')
  new EditorView({ parent: el, state: EditorState.create({ doc, extensions: [noteLook({ live: livePreview([], () => null) })] }) })
  return el
}
const rendered = (md: string) => {
  const el = document.createElement('div')
  el.innerHTML = renderMarkdown(md)
  el.querySelectorAll('br').forEach((b) => b.replaceWith('\n'))
  return el
}
/** The words with this look, those side by side as one. */
const words = (el: Element, of: string) => [...el.querySelectorAll(of)].map((x) => x.textContent).join('').replace(/\s+/g, '')
const same = (md: string) => {
  const [e, r] = [editor(md), rendered(md)]
  const got = { hl: words(r, 'mark'), comment: words(r, '.comment') }
  expect({ hl: words(e, '.cm-md-highlight'), comment: words(e, '.cm-md-comment') }, md).toEqual(got)
  return got
}

it('highlights', () => {
  expect(same('some ==highlighted words== here, ==and== more').hl).toBe('highlightedwordsand')
  expect(same('==with **bold** in it==').hl).toBe('withboldinit')
  expect(rendered('==with **bold** in it==').querySelector('mark strong')?.textContent).toBe('bold')
  expect(same('**bold ==both==**').hl).toBe('both')
  expect(same('- [ ] ==call== Ana').hl).toBe('call')
  for (const no of ['a == b and c == d', '`==code==`', '```\n==code==\n```', '=== three ===', '====', 'one ==open', '== spaced ==', 'Title\n=====', '==a\n\nb==']) expect(same(no).hl, no).toBe('')
})

it('comments, never hidden', () => {
  expect(same('before %%mine%% after').comment).toBe('%%mine%%')
  expect(same('one %%over\ntwo%% lines').comment).toBe('%%overtwo%%')
  expect(same('text\n%%\nfirst\n\nsecond **x**\n%%\nafter').comment).toBe('%%firstsecond**x**%%')
  expect(same('> %%\n> in a quote\n> %%\n\nafter').comment).toBe('%%inaquote%%')
  expect(same('%%\nnot ended\n\nyet').comment).toBe('%%notendedyet')
  for (const no of ['100%% sure', '`%%code%%`', '```\n%%\ncode\n%%\n```']) expect(same(no).comment, no).toBe('')
  expect(renderMarkdown('%%<img src=x onerror=alert(1)>%%')).not.toContain('<img')
})

it('the editor hides the = and keeps the %', () => {
  expect(editor('first\n\na ==b== %%c%%').querySelectorAll('.cm-line')[2].textContent).toBe('a b %%c%%')
})

it('lists have the words, without the marks or the comments', () => {
  expect(plainLine('- a ==b c== d')).toBe('a b c d')
  expect(excerpt('%%\nto self\n\nmore\n%%\n%%x%%\nThe ==first== line %%not this%%')).toBe('The first line')
  expect(preview('%%x%%\n\nThe ==first== line')).toBe('The first line')
  expect(snippetOf('a ==marked== word', ['word'])).toBe('a marked <mark>word</mark>')
})

it('takes no longer on a long text full of marks that don’t end', () => {
  for (const bit of ['==a ', '%% ', '%%\n', '==\n', '%%a\n\n']) {
    const started = performance.now()
    renderMarkdown(bit.repeat(20_000))
    excerpt(bit.repeat(20_000))
    expect(performance.now() - started, bit).toBeLessThan(3000)
  }
})
