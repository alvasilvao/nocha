// @vitest-environment happy-dom
// Recent notes on Search (components/RecentNotes.tsx): its two tabs, and what each row says; and when a note counts as opened (hooks/use-note-opened.ts).
import { aside } from '#/lib/server-fetch'
import { root, router, server } from './ui'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { Tree } from '#/components/note-actions'

const loaded = (o?: { select?: (d: unknown) => unknown }) => (o?.select ? o.select(root) : root)
vi.doMock('@tanstack/react-router', () => ({
  useRouter: () => router,
  useNavigate: () => router.navigate,
  useMatch: () => undefined,
  useLoaderData: loaded,
  getRouteApi: () => ({ useLoaderData: loaded }),
  Link: ({ children }: { children: React.ReactNode }) => <a href="/x">{children}</a>,
}))
const { RecentOnSearch } = await import('#/components/RecentNotes')
const { useNoteOpened } = await import('#/hooks/use-note-opened')

const all = ['a', 'b', 'c'].map((t) => ({ id: `Work/Plans/${t}`, title: t, folder: 'Work/Plans' }))
const tree = { notes: all, posts: {} } as unknown as Tree
const recent = { opened: [...all.map((n) => n.id), 'Gone'], updated: [{ id: 'Work/Plans/c', who: 'Scout', when: '14:27' }] }
Object.assign(root, { notesTree: { ...tree, folders: [], channels: [] }, stars: [], noteReminders: {} })
const rows = () => screen.getAllByRole('link').map((a) => a.textContent)

it('shows what I opened first, with its folder; Updated says who and when, and stays picked', () => {
  const { unmount } = render(<RecentOnSearch recent={recent} tree={tree} />)
  expect(rows()).toEqual(['aPlans', 'bPlans', 'cPlans'])
  fireEvent.click(screen.getByText('Updated automatically'))
  expect(rows()).toEqual(['cScout · 14:27'])
  unmount()
  render(<RecentOnSearch recent={recent} tree={tree} />)
  expect(rows()).toEqual(['cScout · 14:27'])
})

it('isn’t there with nothing to show', () => {
  const { container } = render(<RecentOnSearch recent={{ opened: [], updated: [] }} tree={tree} />)
  expect(container.textContent).toBe('')
})

it('a note counts as opened once it’s been on screen a moment, not in passing', () => {
  vi.useFakeTimers()
  const Page = ({ id }: { id: string }) => (useNoteOpened(id), null)
  const { rerender } = render(<Page id="A" />)
  vi.advanceTimersByTime(500)
  rerender(<Page id="B" />)
  vi.advanceTimersByTime(2500)
  vi.useRealTimers()
  expect(server.markOpened.mock.calls).toEqual([[{ data: 'B', fetch: aside }]])
})
