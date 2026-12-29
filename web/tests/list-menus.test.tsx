// @vitest-environment happy-dom
// The rows of the pages that list things have Nocha's menu on a right-click or a long-press: Reminders, Catch up's list, Trash,
// and a folder's files (the side panel's, notes', to-dos' and agents' have tests of their own).
import { enqueue, longPress, pressToast, router, server, toast } from './ui'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'

const page = { data: {} as unknown }
vi.doMock('@tanstack/react-router', () => ({
  createFileRoute: () => (o: object) => ({ ...o, useLoaderData: () => page.data, useParams: () => ({}), useSearch: (o?: { select?: (s: object) => unknown }) => (o?.select ? o.select({}) : {}) }),
  useRouter: () => router,
  useNavigate: () => router.navigate,
  useLoaderData: (o?: { select?: (d: unknown) => unknown }) => (o?.select ? o.select({ channels: [] }) : { channels: [] }),
  useMatch: () => undefined,
  getRouteApi: () => ({ useLoaderData: (o?: { select?: (d: unknown) => unknown }) => (o?.select ? o.select({}) : {}) }),
  Link: ({ ref, children, 'data-menu': menu }: { ref?: React.Ref<HTMLAnchorElement>; children: React.ReactNode; 'data-menu'?: string }) => <a ref={ref} href="/x" data-menu={menu}>{children}</a>,
}))
vi.doMock('#/lib/outbox', () => ({ enqueue, useOutbox: () => [], postUnreadNow: (p: { unread: boolean }) => p.unread, unreadNow: (_: string, n: number) => n, answersNow: (_: string, n: number) => n, newNotesNow: (n: number) => n, noteUnseenNow: (n: { unseen: boolean }) => n.unseen, remindersNow: (n: number) => n, useOutboxEvents: () => {} }))
vi.doMock('#/components/ListWithThread', () => ({ ListWithThread: ({ children }: { children: React.ReactNode }) => children }))
vi.doMock('#/components/IconTile', () => ({ IconTile: () => null }))
vi.doMock('#/components/PaneHeader', () => ({ PaneHeader: () => null, Empty: () => null }))

const show = (route: unknown, data: unknown) => {
  page.data = data
  const Page = (route as { component: () => React.ReactNode }).component
  return render(<Page />)
}
const names = async () => (await screen.findAllByRole('menuitem')).map((i) => i.querySelector('span')?.textContent ?? i.textContent)
const rightClick = (el: Element) => expect(fireEvent.contextMenu(el, { clientX: 5, clientY: 5 })).toBe(false)

beforeEach(() => {
  router.buildLocation = () => ({ href: '/x' })
})

it('Reminders: marks it read or unread, without opening it', async () => {
  const { Route } = await import('#/routes/reminders')
  const item = { id: 4, kind: 'reminder', title: 'Call Ana', body: '', url: '/messages/9', day: '2026-01-05', time: '09:00', read: false }
  show(Route, { today: '2026-01-05', items: [item, { ...item, id: 5, title: 'Seen', read: true }] })
  rightClick(screen.getByText('Seen'))
  expect(await names()).toEqual(['Mark unread', 'Open in new tab', 'Copy link'])
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
  longPress(screen.getByText('Call Ana'))
  // The row's button has the same name: the sheet's is the one in the dialog.
  const dialog = await screen.findByRole('dialog')
  fireEvent.click([...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Mark read')!)
  await waitFor(() => expect(enqueue).toHaveBeenCalledExactlyOnceWith({ kind: 'notifications-read', ids: [4], read: true }))
  expect(router.history.push).not.toHaveBeenCalled()
})

it('Catch up’s list: marks a post, and goes to its channel', async () => {
  const { Route } = await import('#/routes/catch-up_.all.{-$thread}')
  const post = { id: 7, channel: { id: 'trips', name: 'trips', icon: '⛵' }, title: 'Boat', text: '', replies: 0, unread: true, day: '2026-01-05', time: '09:00' }
  show(Route, { items: [post], today: '2026-01-05', thread: null })
  rightClick(screen.getByText(/Boat/))
  expect(await names()).toEqual(['Mark read', 'Open in ~trips', 'Add to To-do', 'Remind me', 'Open in new tab', 'Copy link'])
  fireEvent.click(screen.getByRole('menuitem', { name: 'Mark read' }))
  await waitFor(() => expect(enqueue).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: 'post-read', postId: 7, read: true })))
})

it('New in notes’ list: a run of several notes unfolds; marks seen only what’s unseen, with Undo', async () => {
  vi.doMock('#/components/note-actions', () => ({ useAllNotes: () => ({}), NoteMenu: ({ children }: { children: (ref: null, open: boolean) => React.ReactNode }) => children(null, false) }))
  const { Route } = await import('#/routes/notes-news_.all')
  const note = (id: string, unseen: boolean) => ({ id, hash: `h-${id}`, title: id, folder: '', summary: 'new note', unseen })
  const run = { id: 1, who: '🗒 Daily review', how: 'after its run', day: '2026-01-05', time: '09:00', notes: [note('Olivia', true), note('Boat', false)] }
  show(Route, { today: '2026-01-05', items: [run, { ...run, id: 2, who: 'Outside Nocha', notes: [note('Trip', false)] }] })
  expect(screen.queryByText('Boat')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: /Daily review/ }))
  expect(screen.getByText('Boat')).toBeTruthy()
  // The run already seen has no button.
  fireEvent.click(screen.getByRole('button', { name: 'Mark seen' }))
  await waitFor(() => expect(enqueue).toHaveBeenCalledExactlyOnceWith({ kind: 'notes-seen', notes: [{ id: 'Olivia', hash: 'h-Olivia' }], undoKey: expect.any(String) }))
  await waitFor(() => expect(toast).toHaveBeenCalled())
  pressToast()
  expect(enqueue).toHaveBeenLastCalledWith({ kind: 'reads-undo', undoKey: enqueue.mock.calls[0][0].undoKey })
})

it('Trash: restores it', async () => {
  const { Route } = await import('#/routes/trash')
  server.restoreFromTrash.mockResolvedValue({ ok: true, to: 'Trips/Boat' })
  show(Route, [{ name: 'x1', from: 'Trips/Boat', kind: 'note', deletedAt: 1 }])
  rightClick(screen.getByText('Boat'))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Restore' }))
  await waitFor(() => expect(server.restoreFromTrash).toHaveBeenCalledExactlyOnceWith({ data: 'x1' }))
})

it('a file in a folder: its menu, as in a note', async () => {
  const { FileRow } = await import('#/components/note-rows')
  const showFolder = vi.fn()
  const file = { path: 'Trips/map.pdf', name: 'map.pdf', folder: 'Trips', url: '/api/file/Trips/map.pdf', size: 10, when: '' }
  render(<FileRow file={file} menus={{ actions: { showFolder } } as never} />)
  rightClick(screen.getByText('map.pdf'))
  expect(await names()).toEqual(expect.arrayContaining(['Download', 'Copy ![[link]]']))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Trips' }))
  expect(showFolder).toHaveBeenCalledExactlyOnceWith('Trips')
})

it('a file in a folder: a click opens it beside the list on a computer; with ⌘, on a phone, or a kind only downloaded, it’s the link', async () => {
  const { FileRow } = await import('#/components/note-rows')
  const viewport = await import('#/lib/viewport')
  const wide = vi.spyOn(viewport, 'isWide').mockReturnValue(true)
  const row = (name: string) => ({ path: `Trips/${name}`, name, folder: 'Trips', url: `/api/file/Trips/${name}`, size: 10, when: '' })
  const menus = { actions: {}, besideFile: 'Trips/map.png' } as never
  render(<><FileRow file={row('map.png')} menus={menus} /><FileRow file={row('all.zip')} menus={menus} /></>)
  const map = screen.getByText('map.png')
  expect(map.closest('[data-open]')).toBeTruthy()
  expect(screen.getByText('all.zip').closest('[data-open]')).toBeNull()
  expect(fireEvent.click(map)).toBe(false)
  expect(router.history.push).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('side=file%3ATrips%2Fmap.png'), expect.anything())
  expect(fireEvent.click(map, { metaKey: true })).toBe(true)
  expect(fireEvent.click(screen.getByText('all.zip'))).toBe(true)
  wide.mockReturnValue(false)
  expect(fireEvent.click(map)).toBe(true)
  expect(router.history.push).toHaveBeenCalledOnce()
  wide.mockRestore()
})
