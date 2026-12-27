// @vitest-environment happy-dom
// All notes by tag (routes/tags.index.tsx) and a tag's page (routes/tags.$.tsx): nested tags are inside their parent, as folders are.
import { root, router } from './ui'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

const note = { id: 'Topics/Colour', title: 'Colour', folder: 'Topics', when: '08:15', excerpt: 'Colour', lines: ['Greys by blue #design', 'Less red #design'] }
const view = { tag: 'design', nested: [{ tag: 'design/type', count: 1 }, { tag: 'design/type/serif', count: 1 }], notes: [note], total: 1 }
vi.doMock('@tanstack/react-router', () => ({
  createFileRoute: () => (o: object) => ({ ...o, useLoaderData: () => view, useSearch: () => ({}) }),
  useRouter: () => router,
  useNavigate: () => router.navigate,
  useMatch: () => undefined,
  useLoaderData: (o?: { select?: (d: unknown) => unknown }) => (o?.select ? o.select(root) : root),
  Link: ({ children }: { children: React.ReactNode }) => <a href="/x">{children}</a>,
}))
vi.doMock('#/components/PaneHeader', () => ({
  Empty: ({ children }: { children: React.ReactNode }) => <p>{children}</p>,
  PaneHeader: ({ children }: { children: React.ReactNode }) => <header>{children}</header>,
}))
const page = async (r: Promise<{ Route: unknown }>) => ((await r).Route as { component: React.ComponentType }).component
const Tags = await page(import('#/routes/tags.index'))
const Tag = await page(import('#/routes/tags.$'))

const show = (Page: React.ComponentType) => {
  const tags = [{ tag: 'craft', count: 1 }, { tag: 'design', count: 2 }, ...view.nested]
  Object.assign(root, { stars: [], noteReminders: {}, notesTree: { folders: [], notes: [], channels: [], posts: {}, tags, version: 1 } })
  render(<Page />)
}
const rows = () => [...document.querySelectorAll('a[data-row], section a')].map((a) => a.textContent)
const type = (q: string) => fireEvent.change(screen.getByRole('searchbox'), { target: { value: q } })

it('lists the tags at the top; the box finds the nested ones too', () => {
  show(Tags)
  expect(rows()).toEqual(['craft1 note', 'design2 notes'])
  type('type')
  expect(rows()).toEqual(['design/type1 note', 'design/type/serif1 note'])
})

it('goes to the folders with the switch', () => {
  show(Tags)
  fireEvent.click(screen.getByRole('button', { name: 'Folders' }))
  expect(router.navigate).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ to: '/folders/$', params: { _splat: '' } }))
})

it('has a tag’s own nested tags, then its notes with the lines that carry it', () => {
  show(Tag)
  expect(rows()).toEqual(['type1 note', 'Colour08:15Topics · Greys by blue #designLess red #design'])
  type('zzz')
  screen.getByText('Nothing here by that name.')
})
