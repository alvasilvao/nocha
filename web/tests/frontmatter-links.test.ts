// @vitest-environment happy-dom
// A note's properties in the editor (components/frontmatter.ts): a web address is a link, and nothing else is.
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { expect, it } from 'vitest'
import { frontmatter } from '#/components/frontmatter'

it('shows a web address as a link; a press on it leaves the properties as they are', () => {
  const doc = '---\ntype: company\nwebsite: https://www.example.com/\nodd: javascript:alert(1)\n---\nText\n'
  const view = new EditorView({ parent: document.body, state: EditorState.create({ doc, selection: { anchor: doc.length }, extensions: frontmatter }) })
  const links = [...view.dom.querySelectorAll<HTMLAnchorElement>('a')]
  expect(links.map((a) => [a.textContent, a.dataset.href, a.className])).toEqual([['https://www.example.com/', 'https://www.example.com/', 'cm-mdlink']])
  links[0].dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
  expect(view.state.selection.main.head).toBe(doc.length)
  expect(view.dom.querySelector('.cm-properties')).not.toBeNull()
  view.destroy()
})
