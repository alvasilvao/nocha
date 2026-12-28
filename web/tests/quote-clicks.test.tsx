// @vitest-environment happy-dom
// A click anywhere on a quote goes where it's from: in a post (hooks/use-open-note.ts) and in a note's editor
// (components/link-press.ts, live-preview.ts, quote-folds.ts).
import { router } from './ui'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { linkPress, quotePressed } from '#/components/link-press'
import { livePreview } from '#/components/live-preview'
import { quoteFolds } from '#/components/quote-folds'
import { useWikilinkClicks } from '#/hooks/use-open-note'

const POST = `
  <blockquote class="quote-from"><p><b>Words</b> <a href="#x" class="other">inner</a><br>— <a href="/notes/ideas#%5Ek3f9a" class="wikilink" data-note="Ideas">Ideas</a></p></blockquote>
  <blockquote><p><i>No source</i></p></blockquote>
  <div class="embed"><p class="embed-head"><a href="/notes/trips#Tour" class="wikilink" data-note="Trips">Trips</a></p><p><u>card</u></p></div>`
function Page() {
  useWikilinkClicks()
  return <div dangerouslySetInnerHTML={{ __html: POST }} />
}

beforeEach(() => {
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as unknown as typeof window.matchMedia
})
const views: EditorView[] = []
afterEach(() => {
  for (const v of views.splice(0)) v.destroy()
  document.getSelection()?.removeAllRanges()
})

it('in a post: the note, at the line', () => {
  const { container } = render(<Page />)
  const click = (sel: string) => fireEvent.click(container.querySelector(sel)!)
  click('i')
  click('.other')
  expect(router.navigate).not.toHaveBeenCalled()
  click('b')
  expect(router.navigate).toHaveBeenLastCalledWith(expect.objectContaining({ params: { _splat: 'ideas' }, hash: '^k3f9a' }))
  click('u')
  expect(router.navigate).toHaveBeenLastCalledWith(expect.objectContaining({ params: { _splat: 'trips' }, hash: 'Tour' }))
  expect(router.navigate).toHaveBeenCalledTimes(2)
})

it('in a post: not while text is selected', () => {
  const { container } = render(<Page />)
  document.getSelection()!.selectAllChildren(container.querySelector('b')!)
  fireEvent.click(container.querySelector('b')!)
  expect(router.navigate).not.toHaveBeenCalled()
})

const open = (doc: string, opens = true) => {
  const state = EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage }), livePreview([], () => null), linkPress(() => opens), quoteFolds] })
  const v = new EditorView({ parent: document.body, state })
  views.push(v)
  return v
}
/** Whether the press was taken, so the cursor stays where it is. */
const press = (el: Element) => !el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }))

it('in the editor: its lines, but not the last, nor with the cursor in it', () => {
  const v = open('Text\n\n> one\n> two\n> — [[Ideas#^k3f9a|Ideas]]\n\n> none')
  const lines = () => [...v.dom.querySelectorAll('.cm-quote-line')]
  expect(lines().map(quotePressed)).toEqual(['Ideas#^k3f9a|Ideas', 'Ideas#^k3f9a|Ideas', null, null])
  expect(press(lines()[0])).toBe(true)
  vi.spyOn(v, 'hasFocus', 'get').mockReturnValue(true)
  v.dispatch({ selection: { anchor: v.state.doc.line(4).from } })
  expect(lines().map(quotePressed)).toEqual([null, null, null, null])
})

it('in the editor: a long one’s start opens, Show more shows the rest', () => {
  const doc = `Text\n\n> ${'word '.repeat(80)}\n> — [Tutor](/messages/48)`
  const v = open(doc)
  const fold = () => v.dom.querySelector('.cm-quote-fold')
  expect(quotePressed(fold()!.firstElementChild!)).toBe('/messages/48')
  press(fold()!)
  expect(fold()).not.toBeNull()
  press(v.dom.querySelector('.cm-quote-more')!)
  expect(fold()).toBeNull()
  // Its note is gone: the press only shows the rest.
  const gone = open(doc, false)
  press(gone.dom.querySelector('.cm-quote-fold')!)
  expect(gone.dom.querySelector('.cm-quote-fold')).toBeNull()
})
