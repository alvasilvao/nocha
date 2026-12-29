// @vitest-environment happy-dom
// A note shows formatted before its editor is here, not as markdown (server/note-html.server.ts, components/NoteText.tsx).
import { root } from './ui'
import { act, render } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { noteHtml } from '#/server/note-html.server'

let here: (e: unknown) => void
vi.doMock('@tanstack/react-router', () => ({ useLoaderData: (o: { select: (d: unknown) => unknown }) => o.select(root) }))
vi.doMock('#/lib/note-editor', async () => {
  const { useState } = await import('react')
  return {
    useNoteEditor: () => {
      const [editor, set] = useState<unknown>(null)
      here = (e) => set(() => e)
      return editor
    },
  }
})
const { NoteText } = await import('#/components/NoteText')
beforeEach(() => void Object.assign(root, { notesTree: { notes: [] } }))

const editor = { initial: () => '', notes: [], onChange: () => {}, onOpenLink: () => {} }
const BODY = '---\ntags: [study]\n---\n# Rich\n\n**Bold** words\n- [ ] milk'

it('leaves out the frontmatter, and a title that only says its name again', () => {
  const html = noteHtml(BODY, 'rich')!
  expect(html).toContain('<strong>Bold</strong>')
  expect(html).not.toMatch(/study|<h1|<hr/)
  expect(noteHtml(BODY, 'Other')).toContain('<h1>Rich</h1>')
  expect(noteHtml('# Rich\n', 'Rich')).toContain('<h1>')
  expect(noteHtml('a\n\n---\nb\n\n---\nc', 'Rich')).toContain('a')
  expect(noteHtml('x'.repeat(200_001), 'Rich')).toBeUndefined()
})

it('shows it formatted until the editor is here, then only the editor', () => {
  const { container } = render(<NoteText {...editor} body={BODY} html={noteHtml(BODY, 'Rich')} />)
  expect(container.querySelector('.md strong')?.textContent).toBe('Bold')
  expect(container.querySelector('a.tag')?.textContent).toBe('#study')
  expect(container.textContent).not.toMatch(/\*\*|---|\[ \]/)
  act(() => here(() => <p>the editor</p>))
  expect(container.textContent).toBe('the editor')
})

it('a post far from the screen is formatted too, and without html it’s the text as it is', () => {
  const far = render(<NoteText {...editor} body={BODY} html={noteHtml(BODY, 'Rich')} plain />)
  act(() => here(() => <p>the editor</p>))
  expect(far.container.querySelector('.md strong')).not.toBeNull()
  expect(render(<NoteText {...editor} body={BODY} />).container.textContent).toBe(BODY)
})
