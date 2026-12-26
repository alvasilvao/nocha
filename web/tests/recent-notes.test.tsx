// @vitest-environment happy-dom
// Recent in the side panel (components/RecentNotes.tsx): its two tabs, and what each row says; and when a note counts as opened (hooks/use-note-opened.ts).
import { router, server } from './ui'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { Notes } from '#/components/NotesSection'

vi.doMock('@tanstack/react-router', () => ({
  useRouter: () => router,
  useNavigate: () => router.navigate,
  useParams: () => undefined,
  useLoaderData: () => ({}),
  Link: ({ children }: { children: React.ReactNode }) => <a href="/x">{children}</a>,
}))
const { RecentSection } = await import('#/components/RecentNotes')
const { useNoteOpened } = await import('#/hooks/use-note-opened')

const all = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((t) => ({ id: `Work/Plans/${t}`, title: t, folder: 'Work/Plans' }))
const notes = {
  tree: { notes: all, posts: {} }, open: new Set(), full: new Set(), channels: new Map(), actions: { isStarred: () => false, reminderOf: () => null },
} as unknown as Notes
const recent = { opened: [...all.map((n) => n.id), 'Gone'], updated: [{ id: 'Work/Plans/c', who: 'Scout', when: '14:27' }] }
const rows = () => screen.getAllByRole('link').map((a) => a.textContent)

it('shows what I opened first, with its folder; Updated says who and when, and stays picked', () => {
  const { unmount } = render(<RecentSection recent={recent} notes={notes} />)
  expect(rows()).toEqual(['aPlans', 'bPlans', 'cPlans', 'dPlans', 'ePlans'])
  screen.getByText('2 more…')
  fireEvent.click(screen.getByText('Updated'))
  expect(rows()).toEqual(['cScout · 14:27'])
  unmount()
  render(<RecentSection recent={recent} notes={notes} />)
  expect(rows()).toEqual(['cScout · 14:27'])
})

it('isn’t there with nothing to show', () => {
  const { container } = render(<RecentSection recent={{ opened: [], updated: [] }} notes={notes} />)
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
  expect(server.markOpened.mock.calls).toEqual([[{ data: 'B' }]])
})
