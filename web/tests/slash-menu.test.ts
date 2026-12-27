// @vitest-environment happy-dom
// The "/" menu in a note: back when the letters that matched nothing are deleted.
import { autocompletion, currentCompletions } from '@codemirror/autocomplete'
import { deleteCharBackward } from '@codemirror/commands'
import { EditorView } from '@codemirror/view'
import { afterEach, expect, it, vi } from 'vitest'
import { reopenOnDelete, slashCompletion } from '#/components/editor-actions'

let view: EditorView
afterEach(() => view.destroy())

const open = () => currentCompletions(view.state).length
const type = (text: string) => {
  const at = view.state.selection.main.head
  view.dispatch({ changes: { from: at, insert: text }, selection: { anchor: at + text.length }, userEvent: 'input.type' })
}

it('comes back after deleting what matched nothing', async () => {
  view = new EditorView({ parent: document.body, extensions: [autocompletion({ override: [slashCompletion] }), reopenOnDelete] })
  type('/')
  await vi.waitFor(() => expect(open()).toBeGreaterThan(5))
  const all = open()
  type('z')
  type('z')
  await vi.waitFor(() => expect(open()).toBe(0))
  await new Promise((r) => setTimeout(r, 200))
  deleteCharBackward(view)
  deleteCharBackward(view)
  expect(view.state.doc.toString()).toBe('/')
  await vi.waitFor(() => expect(open()).toBe(all))
  // Without the /, no menu.
  deleteCharBackward(view)
  await new Promise((r) => setTimeout(r, 200))
  expect(open()).toBe(0)
})
