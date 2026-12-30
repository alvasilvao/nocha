// @vitest-environment happy-dom
// Every tag (routes/tags.index.tsx) and a tag's page (routes/tags.$.tsx): nested tags are inside their parent, as folders are.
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
const { RecentFilter } = await import('#/components/RecentRows')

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

it('picks one of Folders, Opened by you and Updated automatically, in that order; Folders is on with none asked for', () => {
  const { rerender } = render(<RecentFilter top />)
  const all = () => screen.getAllByRole('button').map((b) => [b.textContent, b.getAttribute('aria-pressed')])
  expect(all()).toEqual([['Folders', 'true'], ['Opened by you', 'false'], ['Updated automatically', 'false']])
  const asks = (name: string) => {
    fireEvent.click(screen.getByRole('button', { name }))
    return (router.navigate.mock.lastCall as unknown as [{ search: (s: object) => object }])[0].search({ show: 'updated' })
  }
  expect(asks('Opened by you')).toEqual({ show: 'opened' })
  expect(asks('Folders')).toEqual({ show: undefined })
  rerender(<RecentFilter show="opened" top />)
  expect(all()).toEqual([['Folders', 'false'], ['Opened by you', 'true'], ['Updated automatically', 'false']])
})

it('has a tag’s own nested tags, then its notes with the lines that carry it', () => {
  show(Tag)
  expect(rows()).toEqual(['type1 note', 'Colour08:15Topics · Greys by blue #designLess red #design'])
  type('zzz')
  screen.getByText('Nothing here by that name.')
})
