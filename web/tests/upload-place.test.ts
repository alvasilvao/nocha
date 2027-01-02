// @vitest-environment happy-dom
// Where a picture goes when the text was written on while it uploaded (lib/upload.ts, components/NoteEditor.tsx).
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { expect, it, vi } from 'vitest'

let done = (_: string) => {}
const notPlaced = vi.fn()
vi.mock('#/lib/upload', async (real) => ({ ...(await real<object>()), uploadFiles: () => new Promise<string>((r) => (done = r)), notPlaced: (t: string) => notPlaced(t) }))
const { movedTo } = await import('#/lib/upload')
const { insertFiles, uploadPlaces } = await import('#/components/NoteEditor')

it('follows the text around it', () => {
  expect(movedTo('one two', 'one two', 3)).toBe(3)
  expect(movedTo('one two', 'zero one two', 3)).toBe(8)
  expect(movedTo('one two', 'one two three', 3)).toBe(3)
  expect(movedTo('one two', '', 3)).toBe(0)
})

const open = (doc: string) => {
  const view = new EditorView({ state: EditorState.create({ doc, selection: { anchor: 3 }, extensions: [uploadPlaces] }), parent: document.body })
  return view
}

it('in the editor: where it was dropped, the cursor left where I write', async () => {
  const v = open('one\ntwo')
  const going = insertFiles(v, [new File(['x'], 'a.png')], 3)
  v.dispatch({ changes: { from: 0, insert: 'zero\n' } })
  v.dispatch({ changes: { from: v.state.doc.length, insert: ' more' }, selection: { anchor: v.state.doc.length + 5 } })
  done('![[a.png]]')
  await going
  expect(v.state.doc.toString()).toBe('zero\none\n![[a.png]]\ntwo more')
  expect(v.state.selection.main.head).toBe(v.state.doc.length)
  expect(v.state.field(uploadPlaces)).toEqual([])
  v.destroy()
})

it('closed meanwhile: says so', async () => {
  const v = open('one')
  const going = insertFiles(v, [new File(['x'], 'a.png')], 3)
  v.destroy()
  done('![[a.png]]')
  await going
  expect(notPlaced).toHaveBeenCalledExactlyOnceWith('![[a.png]]')
})
