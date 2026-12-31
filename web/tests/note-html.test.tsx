// @vitest-environment happy-dom
// A note shows as its editor will draw it before the editor is here (server/note-html.server.ts, components/NoteText.tsx):
// the same elements, so nothing on the screen moves when it comes. A rule of the editor's that the server's drawing
// misses fails here.
import { root, router } from './ui'
import fs from 'node:fs'
import path from 'node:path'
import { act, fireEvent, render, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'react'
import { syntaxTree } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { currentCompletions, startCompletion } from '@codemirror/autocomplete'
import { noteLook, opened } from '#/components/note-look'
import { placeFinder } from '#/lib/place-links'
import { drawnOf } from '#/server/drawn-blocks.server'
import { drawNote, noteHtml } from '#/server/note-html.server'

let here: (e: unknown) => void
vi.doMock('#/lib/note-editor', async () => {
  const { useState } = await import('react')
  return {
    editorViews: new WeakMap(),
    useNoteEditor: () => {
      const [editor, set] = useState<unknown>(null)
      here = (e) => set(() => e)
      return editor
    },
  }
})
vi.doMock('#/lib/note-cards', () => ({ loadCards: async () => {} }))
const { NoteText } = await import('#/components/NoteText')
const { NoteEditor } = await import('#/components/NoteEditor')
beforeEach(() => {
  localStorage.clear()
  Object.assign(root, { notesTree: { notes: [], folders: [], channels: [] } })
})

const notes = [{ id: 'Trips/Boat', title: 'Boat', folder: 'Trips' }]
const places = { find: placeFinder({ projects: [{ id: 8, ref: 'boat' }], channels: ['football'], folders: ['Trips', 'Jobs/Football'], marked: [{ folder: 'Jobs/Football', name: 'football' }] }), names: [] }

/** The editor's text and the server's, each element on a line. */
function both(body: string, { shortQuotes = false } = {}) {
  const props = { initial: () => body, notes, places, drawn: drawnOf(body), title: 'Rich', shortQuotes, onChange: () => {}, onOpenLink: () => {} } as ComponentProps<typeof NoteEditor>
  const { container, unmount } = render(<NoteEditor {...props} />)
  const editor = container.querySelector('.cm-content')!
  const served = document.createElement('div')
  served.innerHTML = drawNote(body, { title: 'Rich', shortQuotes, notes, find: places.find, drawn: drawnOf(body) })
  const shown = [linesOf(editor), linesOf(served.querySelector('.cm-content')!)]
  unmount()
  return shown
}
const linesOf = (el: Element): string[] =>
  [...el.childNodes].flatMap((n) => {
    if (n.nodeType === Node.TEXT_NODE) return n.textContent ? [JSON.stringify(n.textContent)] : []
    const e = n as Element
    const attrs = [...e.attributes].filter((a) => a.value || a.name !== 'class').map((a) => `${a.name}=${a.value.replace(/;?\s*$/, '').replace(/\s+/g, ' ')}`).sort()
    return [`<${e.localName} ${attrs.join(' ')}>`, ...linesOf(e).map((l) => '  ' + l)]
  })

const TEXTS: Record<string, string> = {
  footnotes: 'one[^b] two^[right **here**] three[^a] none[^x]\n\n[^a]: words of [[Boat]]\n    more of it\n\n    and more\n[^b]: other\n\nafter\n\n> [^c]: in a quote\n',
  'highlights and comments': 'a ==marked **bold**== and %%a comment%% here\n\n> %%\n> quoted\n> %%\n> after\n\n%%\nfirst\n\nsecond\n%%\n- ==item==\n',
  words: 'One line\nanother **bold** and *slanted* and ***both***, ~~gone~~, `code` & <b>tag</b> "quoted"\n\n\nafter two blank ones\n',
  headings: '# Rich\n\n## Two\ntext\n\n### Three `code`\n\n# Other\n#### Four *x*\n\nSetext\n===\n',
  frontmatter: '---\ntags: [study, sport/cycling]\nstatus: open\nwhere: "[[Boat]] and more"\nurl: https://example.com/a\n---\n# Rich\n\nText',
  'an empty frontmatter': '---\n---\ntext',
  lists: '- one\n- two **b**\n  - nested\n    - deeper\n- \n- last\n\n1. first\n2. second\n   - under\n10. tenth\n\ntext\n- right after\n  its second line\n\n* star\n+ plus',
  todos: '- [ ] milk 📅 2026-12-31 14:00 🔔 30m\n- [x] done ✅ 2026-12-01\n- ( ) check\n- (x) checked\n1. [ ] numbered\n- [ ] 09:30 with a time\n- [ ]\n',
  sections: '## Log\n- 09:30 an entry\n- 10:15 another [[Boat]]\n  - under it\n\n## To do\n- [ ] one\n- [ ] two\n\n## Done\n- [x] three ✅ 2026-12-01\n- [x] four\n\nafter',
  links: '[[Boat]] [[Trips/Boat|the boat]] [[Gone]] [[Boat#Sails]] [name](https://example.com/a_b) https://example.com/x, <https://e.com> [mail](mailto:a@b.c) [day](/calendar/day/2026-12-29) [[Jobs/Football/x|~football]] ![pic](https://e.com/a.png) [1] [x][y]',
  marks: '#idea and #sport/cycling, ~football and ~jobs/football, /trips, /:boat and /nothing. A line ^k3f9a\n\\*not slanted\\* \\#no',
  code: 'before\n```js\nconst a = 1 // #no [[no]]\n\nconst b = 2\n```\n\n    indented\n\ninline `#no [[no]] ~football`\n\n```\nnever closed',
  quotes: '> one\n> two **b**\n\n> [!note] Title\n> A callout.\n\n> > deeper\n\n- > in a list\n',
  'a long quote': '> one\n> two\n> three\n> four\n> five\n> six\n>\n> [[Boat]]\n\nafter',
  tables: 'text\n| a | b |\n|---|---|\n| 1 | **2** |\n\n---\n***\nend',
  cards: '![[Boat#Sails]]\n\ntext ![[photo.png]] in a line\n![[photo.png]]',
  'one letter': 'a',
  nothing: '',
  'blank lines at both ends': '\n\ntext\n\n',
  'emoji and tabs': '🇮🇹👩‍👩‍👧 x\ty\n\t- tabbed\n\t\t- twice',
}
for (const [name, body] of Object.entries(TEXTS))
  it.each([false, true])(`${name}: the server's elements are the editor's (short quotes: %s)`, (shortQuotes) => {
    const [editor, served] = both(body, { shortQuotes })
    // An empty note's hint to start writing is the editor's.
    if (name === 'nothing') return expect(served).toEqual(['<div class=cm-line cm-blank>', '  <br >'])
    expect(served).toEqual(editor)
  })

it('what a note at rest is drawn with has its look in styles.css, not in the editor’s theme, which the server hasn’t', () => {
  const drawn = new Set(Object.values(TEXTS).flatMap((body) => [...drawNote(body, { title: 'Rich', shortQuotes: true, notes, find: places.find, drawn: drawnOf(body) }).matchAll(/class="([^"]*)"/g)].flatMap((m) => m[1].split(' '))))
  const theme = /EditorView\.theme\(\{([\s\S]*?)\n\}\)/.exec(fs.readFileSync(path.join(import.meta.dirname, '../src/components/NoteEditor.tsx'), 'utf8'))![1]
  const styled = [...theme.matchAll(/^ {2}'([^']*)':/gm)].flatMap((m) => [...m[1].matchAll(/\.(cm-[\w-]+)/g)].map((c) => c[1]))
  expect(styled.length).toBeGreaterThan(5)
  expect(styled.filter((c) => drawn.has(c))).toEqual([])
})

const editor = { initial: () => '', notes: [], places, onChange: () => {}, onOpenLink: vi.fn() }
const BODY = '---\ntags: [study]\n---\n# Rich\n\n**Bold** words, [[Boat]]\n- [ ] milk'

it('all of a long note is read before it’s drawn, so none of it shows as markdown first', () => {
  const doc = '- 09:30 one **bold** [[Boat]]\n'.repeat(6000)
  const state = opened(EditorState.create({ doc, extensions: noteLook({ live: [] }) }), new Map(), 5000)
  expect(syntaxTree(state).length).toBe(doc.length)
})

it('a note too long to draw at each save has none', () => {
  expect(noteHtml(BODY, 'Rich')).toContain('Bold')
  expect(noteHtml('x'.repeat(200_001), 'Rich')).toBeUndefined()
})

it('shows it formatted until the editor is here, then only the editor', () => {
  const { container } = render(<NoteText {...editor} body={BODY} html={noteHtml(BODY, 'Rich')} />)
  expect(container.querySelector('.cm-md-strong')?.textContent).toBe('Bold')
  expect(container.querySelector('.cm-tag')?.textContent).toBe('#study')
  expect(container.textContent).not.toMatch(/\*\*|---|\[ \]|\[\[/)
  act(() => here(() => <p>the editor</p>))
  expect(container.textContent).toBe('the editor')
})

it('its links open before the editor is here', () => {
  const { container } = render(<NoteText {...editor} body={BODY} html={noteHtml(BODY, 'Rich')} />)
  fireEvent.click(container.querySelector('.cm-wikilink')!)
  expect(editor.onOpenLink).toHaveBeenCalledWith('Boat', expect.anything())
  fireEvent.click(container.querySelector('.cm-tag')!)
  expect(router.history.push).toHaveBeenCalled()
})

it('a post far from the screen is formatted too, and without html it’s the text as it is', () => {
  const far = render(<NoteText {...editor} body={BODY} html={noteHtml(BODY, 'Rich')} plain />)
  act(() => here(() => <p>the editor</p>))
  expect(far.container.querySelector('.cm-md-strong')).not.toBeNull()
  expect(render(<NoteText {...editor} body={BODY} />).container.textContent).toBe(BODY)
})

it('opens a project from its reference in the note without opening its folder', () => {
  const body = 'See /:boat. Also `/:boat`'
  const html = drawNote(body, { title: 'Rich', shortQuotes: false, notes, find: places.find, drawn: drawnOf(body) })
  const { container } = render(<NoteText {...editor} body={body} html={html} />)
  const links = container.querySelectorAll('.cm-place')
  expect(links).toHaveLength(1)
  fireEvent.click(links[0])
  expect(router.navigate).toHaveBeenCalledWith(expect.objectContaining({ to: '/projects/$id', params: { id: '8' } }))
})

it('offers the project by its current title in the note editor and inserts the stable reference', async () => {
  const names = [{ name: '/:boat', project: 'Sailing', channel: false }, { name: '/sailing', channel: false }]
  const props = { ...editor, initial: () => 'See /:sail', places: { ...places, names } } as ComponentProps<typeof NoteEditor>
  const { container } = render(<NoteEditor {...props} />)
  const view = EditorView.findFromDOM(container.querySelector('.cm-content')!)!
  act(() => {
    view.dispatch({ selection: { anchor: view.state.doc.length } })
    startCompletion(view)
  })
  await waitFor(() => expect(currentCompletions(view.state).map((c) => c.apply)).toEqual(['/:boat ']))
})
