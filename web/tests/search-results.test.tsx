// @vitest-environment happy-dom
// The Search page's results (components/SidebarSearch.tsx): the closest names when there are none, and asking the agent.
import { longPress, root, router, server } from './ui'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import type { Tree } from '#/components/note-actions'

const loaded = (o?: { select?: (d: unknown) => unknown }) => (o?.select ? o.select(root) : root)
vi.doMock('#/lib/outbox', () => ({ enqueue: vi.fn(), useOutbox: () => [], unreadNow: (_id: string, n: number) => n, newNotesNow: (n: number) => n, answersNow: (_id: string, n: number) => n, remindersNow: (n: number) => n }))
vi.doMock('@tanstack/react-router', () => ({
  useRouter: () => router,
  useNavigate: () => router.navigate,
  useMatch: () => undefined,
  getRouteApi: () => ({ useLoaderData: loaded }),
  useLoaderData: loaded,
  Link: ({ ref, children }: { ref?: React.Ref<HTMLAnchorElement>; children: React.ReactNode }) => <a ref={ref} href="/x">{children}</a>,
}))
const { SearchResults } = await import('#/components/SidebarSearch')

const tree = { folders: ['Projects'], channels: [], posts: {}, tags: [], version: 1, notes: [{ id: 'Projects/Boat engine', title: 'Boat engine', folder: 'Projects' }] } as Tree
beforeEach(() => void Object.assign(root, { notesTree: tree, stars: [], sections: [], noteReminders: {} }))
const show = (query: string, canAsk = true) => {
  server.searchMessages.mockResolvedValue([])
  server.searchNotes.mockResolvedValue([])
  return render(<SearchResults query={query} channels={[]} tree={tree} canAsk={canAsk} />)
}

it('offers the closest names when nothing is found', async () => {
  show('engne')
  await screen.findByText('Did you mean')
  screen.getByText('Boat engine')
})

it('asks the agent once, only on a tap, and opens the thread', async () => {
  show('what did I decide about the boat')
  const button = await screen.findByText('Ask nocha to look in your notes')
  expect(server.ask).not.toHaveBeenCalled()
  server.ask.mockResolvedValue({ id: 41, error: null })
  fireEvent.click(button)
  fireEvent.click(button)
  await waitFor(() => expect(router.navigate).toHaveBeenCalledWith({ to: '/dms/$agent/{-$thread}', params: { agent: 'nocha', thread: '41' } }))
  expect(server.ask.mock.calls).toEqual([[{ data: { text: 'Look in my notes: what did I decide about the boat', key: expect.any(String) } }]])
})

it('has no Ask when nothing answers', async () => {
  show('zzz', false)
  await screen.findByText(/Nothing found/)
  expect(screen.queryByText(/^Ask /)).toBeNull()
})

it('says nothing about words not searched yet, and says when a search failed', async () => {
  const results = (query: string) => <SearchResults query={query} channels={[]} tree={tree} canAsk={false} />
  const { rerender } = show('zzz', false)
  await screen.findByText('Nothing found for “zzz”.')
  server.searchNotes.mockRejectedValueOnce(new Error('no room'))
  rerender(results('zzzz'))
  screen.getByText('Searching…')
  await screen.findByText('Couldn’t search: no room')
  // Nocha is back.
  window.dispatchEvent(new Event('online'))
  fireEvent.click(screen.getByText('Try again'))
  await screen.findByText('Nothing found for “zzzz”.')
})

it('each result has its own menu: a channel’s, a folder’s, a note’s; a post’s; a thread’s only as links', async () => {
  const channel = { id: 'boat', name: 'boat', icon: '⛵', hue: 0, unread: 2, lastAt: 1, lastWhen: '', lastPreview: '', starred: false, muted: false, push: true, dm: null }
  const boats = { ...tree, folders: ['Boat trips'] }
  Object.assign(root, { notesTree: boats })
  server.getChannelWorkers.mockResolvedValue({})
  server.searchMessages.mockResolvedValue([{ id: 9, channel, authorName: 'Scout', when: 'now', snippet: 'a boat' }])
  server.searchNotes.mockResolvedValue([
    { id: 'Projects/Boat engine', title: 'Boat engine', folder: 'Projects', snippet: '' },
    { id: 'T/1', title: 'Old boat', folder: 'T', snippet: '', thread: { channel: 'boat', postId: 3 } },
  ])
  render(<SearchResults query="boat" channels={[channel]} tree={boats} canAsk={false} />)
  await screen.findByText('~boat', { selector: '.font-medium.truncate' })
  const menu = async (el: Element) => {
    fireEvent.contextMenu(el, { clientX: 5, clientY: 5 })
    const names = (await screen.findAllByRole('menuitem')).map((i) => i.textContent)
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    return names
  }
  expect(await menu(screen.getByText('~boat', { selector: '.font-medium.truncate' }))).toContain('Mark read')
  expect(await menu(screen.getByText('Boat trips'))).toContain('New note here')
  expect(await menu(screen.getByText(/Boat engine/))).toContain('Rename…')
  expect(await menu(screen.getByText(/Thread on/))).toEqual(['Open in new tab', 'Copy link'])
  expect(await menu(screen.getByText('a boat'))).toEqual(['Open in ~boat', 'Add to To-do', 'Remind me', 'Open in new tab', 'Copy link'])
  longPress(screen.getByText(/Boat engine/))
  expect(await screen.findByRole('button', { name: 'Rename…' })).toBeTruthy()
})
