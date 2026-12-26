// @vitest-environment happy-dom
// The Search page's results (components/SidebarSearch.tsx): the closest names when there are none, and asking the agent.
import { router, server } from './ui'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { Tree } from '#/components/note-actions'

vi.doMock('@tanstack/react-router', () => ({
  useRouter: () => router,
  useNavigate: () => router.navigate,
  getRouteApi: () => ({ useLoaderData: () => ({}) }),
  useLoaderData: () => null,
  Link: ({ children }: { children: React.ReactNode }) => <a href="/x">{children}</a>,
}))
const { SearchResults } = await import('#/components/SidebarSearch')

const tree = { folders: ['Projects'], channels: [], posts: {}, tags: [], version: 1, notes: [{ id: 'Projects/Boat engine', title: 'Boat engine', folder: 'Projects' }] } as Tree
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
  const button = await screen.findByText('Ask Assistant to look in your notes')
  expect(server.ask).not.toHaveBeenCalled()
  server.ask.mockResolvedValue({ id: 41, error: null })
  fireEvent.click(button)
  fireEvent.click(button)
  await waitFor(() => expect(router.navigate).toHaveBeenCalledWith({ to: '/dms/$agent/{-$thread}', params: { agent: 'assistant', thread: '41' } }))
  expect(server.ask.mock.calls).toEqual([[{ data: { text: 'Look in my notes: what did I decide about the boat' } }]])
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
