// @vitest-environment happy-dom
// The Starred page (routes/starred.tsx): starred folders, then notes, in their order; not channels, nor what's gone. And a row's star.
import { longPress, root, router, server } from './ui'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

let search: { sort?: 'name'; q?: string } = {}
const lines = { 'Work/Goals': { when: '09:42', excerpt: 'Run more' } }
vi.doMock('@tanstack/react-router', () => ({
  createFileRoute: () => (o: object) => ({ ...o, useLoaderData: () => lines, useSearch: () => search }),
  useRouter: () => router,
  useNavigate: () => router.navigate,
  useMatch: () => undefined,
  useCanGoBack: () => false,
  useRouterState: () => '/starred',
  useLoaderData: (o?: { select?: (d: unknown) => unknown }) => (o?.select ? o.select(root) : root),
  Link: ({ children }: { children: React.ReactNode }) => <a href="/x">{children}</a>,
}))
vi.doMock('#/components/PaneHeader', () => ({
  Empty: ({ children }: { children: React.ReactNode }) => <p>{children}</p>,
  PaneHeader: ({ children }: { children: React.ReactNode }) => <header>{children}</header>,
}))
const { Route } = await import('#/routes/starred')
const Page = (Route as unknown as { component: React.ComponentType }).component

const note = (id: string) => ({ id, title: id.split('/').pop()!, folder: id.split('/').slice(0, -1).join('/') })
const show = (stars: { kind: string; ref: string }[]) => {
  Object.assign(root, {
    stars,
    noteReminders: {},
    notesTree: { folders: ['Trips', 'Work'], notes: ['Trips/Rail', 'Work/Goals'].map(note), channels: [], posts: {}, tags: [], version: 1 },
  })
  return render(<Page />)
}

it('has the starred folders, then the notes, in their order; not channels, nor what’s gone', () => {
  show([
    { kind: 'note', ref: 'Work/Goals' },
    { kind: 'channel', ref: 'football' },
    { kind: 'folder', ref: 'Work' },
    { kind: 'note', ref: 'Gone' },
    { kind: 'folder', ref: 'Trips' },
    { kind: 'note', ref: 'Trips/Rail' },
  ])
  expect(screen.getAllByRole('link').map((a) => a.textContent)).toEqual(['Work1 note', 'Trips1 note', 'Goals09:42Work · Run more', 'RailTrips'])
})

it('by name, or the ones found, when asked', () => {
  const stars = [{ kind: 'folder', ref: 'Work' }, { kind: 'folder', ref: 'Trips' }, { kind: 'note', ref: 'Trips/Rail' }, { kind: 'note', ref: 'Work/Goals' }]
  const names = () => screen.getAllByRole('link').map((a) => a.textContent)
  search = { sort: 'name' }
  const { unmount } = show(stars)
  expect(names()).toEqual(['Trips1 note', 'Work1 note', 'Goals09:42Work · Run more', 'RailTrips'])
  expect(screen.queryByRole('button', { name: 'Edit order' })).toBeNull()
  unmount()
  search = { q: 'rail' }
  show(stars)
  expect(names()).toEqual(['RailTrips'])
  search = {}
})

it('takes a star off from its row, and says so when there’s none', async () => {
  const { unmount } = show([{ kind: 'note', ref: 'Trips/Rail' }])
  const star = screen.getByRole('button', { name: 'Star Rail' })
  expect(star.getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(star)
  await waitFor(() => expect(server.setStarred).toHaveBeenCalledExactlyOnceWith({ data: { kind: 'note', ref: 'Trips/Rail', on: false } }))
  unmount()
  show([])
  screen.getByText(/Nothing starred yet/)
})

it('says in a note’s menu which folder it’s in, and opens it', async () => {
  show([{ kind: 'note', ref: 'Trips/Rail' }])
  longPress(screen.getByText('Rail'))
  await screen.findByText('In folder')
  fireEvent.click(screen.getByRole('button', { name: 'Trips' }))
  await waitFor(() => expect(router.navigate).toHaveBeenCalledExactlyOnceWith({ to: '/folders/$', params: { _splat: 'trips' }, search: {} }))
})

it('keeps the folder button name when the note belongs to a project', async () => {
  Object.assign(root, { projects: [{ folder: 'Trips' }] })
  show([{ kind: 'note', ref: 'Trips/Rail' }])
  longPress(screen.getByText('Rail'))
  const button = await screen.findByRole('button', { name: 'Trips' })
  expect(button.querySelector('svg[aria-label="Project"]')?.getAttribute('aria-hidden')).toBe('true')
})
