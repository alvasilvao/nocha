// @vitest-environment happy-dom
// Folding a note's To do and Done (components/section-folds.ts): on screen only, never the file.
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, expect, it, vi } from 'vitest'
import { isFolded, outsideFolds, sectionFolds } from '#/components/section-folds'
import { foldedSections, toggleSection } from '#/lib/section-folds'
import { todoSections } from '#/lib/tidy-todos'

const NOTE = ['Text', '', '## To do', '- [ ] one', '  more', '- [ ] two', '', '## Done', '- [x] three ✅ 2026-12-24', '- 17:16 captured since'].join('\n')

const views: EditorView[] = []
const open = (doc = NOTE) => {
  const v = new EditorView({ parent: document.body, state: EditorState.create({ doc, extensions: [sectionFolds] }) })
  views.push(v)
  return v
}
const press = (v: EditorView, kind: string) =>
  v.dom.querySelector(`[data-fold=${kind}]`)!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }))

afterEach(() => {
  for (const v of views.splice(0)) v.destroy()
  for (const k of [...foldedSections()]) toggleSection(k)
})

it('a section is its to-dos: not what was added under them', () => {
  expect(todoSections(NOTE.split('\n'))).toEqual([
    { kind: 'open', heading: 2, end: 6, count: 2 },
    { kind: 'done', heading: 7, end: 9, count: 1 },
  ])
  expect(todoSections(['## Done', '- [x] a', '- [ ] new'])).toEqual([{ kind: 'done', heading: 0, end: 2, count: 1 }])
  expect(todoSections(['## Done', 'only text', '```', '## To do', '- [ ] a', '```'])).toEqual([])
})

it('Done starts folded, and stays open once opened', async () => {
  const fresh = async () => {
    vi.resetModules()
    return import('#/lib/section-folds')
  }
  localStorage.clear()
  const first = await fresh()
  expect([...first.foldedSections()]).toEqual(['done'])
  first.toggleSection('done')
  expect([...(await fresh()).foldedSections()]).toEqual([])
})

it('folds in every editor and leaves the text as it was', () => {
  const [a, b] = [open(), open()]
  press(a, 'done')
  for (const v of [a, b]) {
    expect(v.dom.textContent).not.toContain('three')
    expect(v.dom.textContent).toContain('captured since')
    expect(v.dom.textContent).toContain('one')
    expect(v.state.doc.toString()).toBe(NOTE)
  }
  press(b, 'done')
  expect(a.dom.textContent).toContain('three')
})

it('is open while the cursor is in it, and folding takes the cursor out', () => {
  const v = open()
  const at = NOTE.indexOf('three')
  v.dispatch({ selection: { anchor: 1 } })
  press(v, 'done')
  expect(v.state.selection.main.head).toBe(1)
  expect(isFolded(v.state, at)).toBe(true)
  expect(outsideFolds(v.state, at)).toBe(NOTE.indexOf('## Done') + 7)
  v.dispatch({ selection: { anchor: at } })
  expect(isFolded(v.state, at)).toBe(false)
  press(v, 'done')
  expect(isFolded(v.state, at)).toBe(true)
  expect([...foldedSections()]).toEqual(['done'])
})
