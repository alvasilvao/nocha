// @vitest-environment happy-dom
// Every row and heading of the side panel has Nocha's menu (components/RowMenu.tsx), on a right-click and a long-press.
import { enqueue, longPress, root, router, server } from './ui'
import { cleanup, createEvent, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import type { ChannelSummary } from '#/functions/channels'
import { keptText, setKeptText } from '#/lib/kept-text'

vi.doMock('#/components/NavRail', () => ({ BandIcons: () => null }))
vi.doMock('#/lib/unsent-notes', () => ({ useStuckDrafts: () => [] }))
vi.doMock('#/lib/outbox', () => ({ enqueue, unreadNow: (_id: string, n: number) => n, newNotesNow: (n: number) => n, answersNow: (_id: string, n: number) => n, remindersNow: (n: number) => n, useOutbox: () => [] }))
const skipHere = vi.fn()
vi.doMock('#/hooks/use-device-steps', () => ({
  useStepHere: () => () => true,
  useDeviceSteps: () => ({ steps: ['home', 'push'], folded: false, later: false, skip: skipHere, busy: false, showing: false, setShowing: () => {}, home: () => {}, push: () => {}, toggle: () => {} }),
}))
const loaded = (o?: { select?: (d: unknown) => unknown }) => (o?.select ? o.select(root) : root)
vi.doMock('@tanstack/react-router', () => ({
  useRouter: () => router,
  useNavigate: () => router.navigate,
  useLoaderData: loaded,
  useMatch: () => undefined,
  useLocation: (o: { select: (l: { pathname: string }) => unknown }) => o.select({ pathname: '/' }),
  getRouteApi: () => ({ useLoaderData: loaded }),
  Link: ({ to, params: _p, search: _s, activeProps: _a, preload: _l, ...rest }: { to: string; [k: string]: unknown }) => <a href={to} {...rest} />,
}))
const { ChannelList } = await import('#/components/ChannelList')

const channel = (id: string, over: Partial<ChannelSummary> = {}): ChannelSummary => ({
  id, name: id, icon: '#', hue: 0, unread: 0, lastAt: 1, lastWhen: '', lastPreview: '', starred: false, muted: false, push: true, dm: null, ...over,
})
const tree = { folders: ['Trips'], notes: [{ id: 'Trips/Boat', title: 'Boat', folder: 'Trips' }], channels: [], posts: {}, tags: [], version: 1 }
const list = (section: 'home' | 'settings' = 'home', left = ['write', 'channel', 'explore', 'section'], newNotes = 1, anyNotesNews = true) =>
  render(
    <ChannelList
      section={section}
      channels={[channel('daily'), channel('football', { unread: 2 }), channel('trips'), channel('cycling', { starred: true }), channel('dm', { dm: { label: 'Nocha', icon: '🤖' } as never })]}
      stars={[{ kind: 'channel', ref: 'cycling' }]}
      sections={[
        { id: 1, name: 'Mine', items: [{ kind: 'folder', ref: 'Trips' }, { kind: 'note', ref: 'Trips/Boat' }] },
        { id: 2, name: 'Bare', items: [] },
      ]}
      notesTree={tree as never}
      threads={{ unread: 1, any: true }}
      reminders={{ unread: 1, any: true }}
      drafts={1}
      newNotes={newNotes}
      anyNotesNews={anyNotesNews}
      setup={{ left, done: [], did: [], channel: null } as never}
      update="available"
    />,
  )

beforeEach(() => {
  server.getChannelWorkers.mockResolvedValue({})
  Object.assign(root, { settings: { palette: 'x' }, noteReminders: {}, setup: { left: [], done: [], channel: null } })
})

for (const section of ['home', 'settings'] as const)
  it(`${section}: a right-click on any row or heading opens a menu with something in it`, () => {
    const { container } = list(section)
    // Small buttons beside a row (⋯, Edit order, Skip) aren't rows.
    const rows = [...container.querySelectorAll<HTMLElement>('nav a, nav button')].filter((el) => el.tagName === 'A' || !el.matches('[data-slot="button"], [aria-label^="Actions for"]'))
    expect(rows.length).toBeGreaterThan(20)
    const without = rows.filter((el) => {
      const ours = !fireEvent.contextMenu(el, { clientX: 5, clientY: 5 })
      const some = document.querySelectorAll('[role="menuitem"]').length > 0
      const open = document.querySelector('[role="menu"]')
      if (open) fireEvent.keyDown(open, { key: 'Escape' })
      return !ours || !some
    })
    expect(without.map((el) => el.textContent)).toEqual([])
  })

it('held, a heading opens its sheet, and lifting the finger does not fold it', async () => {
  list()
  const heading = screen.getByRole('button', { name: 'Notes' })
  longPress(heading)
  expect(await screen.findByRole('button', { name: 'New folder…' })).toBeTruthy()
  fireEvent.click(heading)
  expect(heading.getAttribute('data-state')).toBe('open')
})

it('a section of mine: its name has what its ⋯ has', async () => {
  list()
  fireEvent.contextMenu(screen.getByRole('button', { name: 'Mine' }))
  const names = (await screen.findAllByRole('menuitem')).map((i) => i.textContent)
  expect(names).toEqual(['Add…', 'Edit order', 'Name and icon…', 'Move sections', 'Delete section'])
})

it.each([
  ['Starred', 0, [0, 1, 2, -1, -2]],
  ['Channels', -1, [-1, 1, 2, 0, -2]],
  ['DM agents', -2, [-2, 1, 2, 0, -1]],
])('%s is among my sections: dragged by its name, and in Move sections', async (name, id, order) => {
  list()
  const heading = screen.getAllByRole('button', { name }).find((b) => b.closest(`[data-panel-section="${id}"]`))!
  expect(heading.getAttribute('draggable')).toBe('true')
  const dataTransfer = { types: ['application/x-nocha-panel'], setData: vi.fn() }
  fireEvent.dragStart(heading, { dataTransfer })
  const first = screen.getByRole('region', { name: 'Mine' })
  first.getBoundingClientRect = () => new DOMRect(0, 10, 100, 10)
  for (const what of ['dragOver', 'drop'] as const) fireEvent(first, Object.defineProperty(createEvent[what](first, { dataTransfer }), 'clientY', { value: 0 }))
  await waitFor(() => expect(server.sortSections).toHaveBeenCalledExactlyOnceWith({ data: order }))
  fireEvent.contextMenu(heading)
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Move sections' }))
  expect(screen.getAllByRole('button', { name: /^Move / }).map((b) => b.getAttribute('aria-label'))).toEqual(['Move Mine', 'Move Bare', 'Move Starred', 'Move Channels', 'Move DM agents'])
})

it('New in notes: all seen, each in the version it has, with Undo', async () => {
  server.getNotesNews.mockResolvedValue([{ notes: [{ id: 'a', hash: '1' }, { id: 'b', hash: '2' }] }])
  list()
  fireEvent.contextMenu(screen.getByText('New in notes'))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Mark all seen' }))
  await waitFor(() => expect(enqueue).toHaveBeenCalledWith({ kind: 'notes-seen', notes: [{ id: 'a', hash: '1' }, { id: 'b', hash: '2' }], left: 0, undoKey: expect.any(String) }))
})

it('New in notes stays with nothing new, and opens its list; not before there ever was any', () => {
  list('home', [], 0)
  const row = screen.getByRole('link', { name: 'New in notes: Nothing new in notes' })
  expect(row.getAttribute('href')).toBe('/notes-news/all')
  expect(row.hasAttribute('data-lit')).toBe(false)
  cleanup()
  list('home', [], 1)
  expect(screen.getByRole('link', { name: /^New in notes/ }).getAttribute('href')).toBe('/notes-news')
  cleanup()
  list('home', [], 0, false)
  expect(screen.queryByText('New in notes')).toBeNull()
})

it('Finish setting up: When you want comes once Superpower your notes is done', () => {
  list('home', ['job', 'write', 'channel', 'explore'])
  expect(screen.getByLabelText('2 left')).toBeTruthy()
  expect(screen.getByText('Superpower your notes')).toBeTruthy()
  for (const name of ['When you want', 'Try a channel', 'Turn on notifications', 'Skip all']) expect(screen.queryByText(name)).toBeNull()
})

it('Finish setting up: what it needs first, then one group where each step has an ✕, this device’s too', async () => {
  server.skipWantSteps.mockResolvedValue(undefined)
  list()
  expect(screen.getByLabelText('1 left')).toBeTruthy() // only what it needs is counted
  expect(screen.getAllByRole('button', { name: /^Skip / }).map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual([
    'Skip all', 'Skip Try a channel', 'Skip Explore your notes', 'Skip Make a section', 'Skip Add to your home screen', 'Skip Turn on notifications',
  ])
  fireEvent.click(screen.getByRole('button', { name: 'Skip Try a channel' }))
  await waitFor(() => expect(server.skipWantSteps).toHaveBeenLastCalledWith({ data: { steps: ['channel'], skip: true } }))
  expect(skipHere).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Skip Turn on notifications' }))
  await waitFor(() => expect(skipHere).toHaveBeenLastCalledWith(['push'], true))
  fireEvent.click(screen.getByRole('button', { name: 'Skip all' }))
  await waitFor(() => expect(skipHere).toHaveBeenLastCalledWith(['home', 'push'], true))
  expect(server.skipWantSteps).toHaveBeenLastCalledWith({ data: { steps: ['channel', 'explore', 'section'], skip: true } })
})

it('keeps Projects on Home and offers creation from a folder menu', async () => {
  list()
  expect(screen.getByRole('link', { name: 'Projects' }).getAttribute('href')).toBe('/projects')
  fireEvent.contextMenu(screen.getByText('Trips'), { clientX: 5, clientY: 5 })
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Create project…' }))
  await waitFor(() => expect(router.history.push).toHaveBeenCalledWith('/dms/nocha/new', expect.anything()))
  expect(keptText('new-thread:dm-nocha')).toContain('from my folder “Trips”')
  setKeptText('new-thread:dm-nocha', '')
})
