// @vitest-environment happy-dom
// A note opened from a list of notes: the list's name, a click beside it, a double-click in full (lib/note-list.ts, components/NoteListLink.tsx).
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const openNote = vi.fn()
const router = { navigate: vi.fn(async () => {}), history: { location: { pathname: '/starred', search: '', hash: '', state: {} } }, state: { matches: [{ loaderData: { notesTree: { folders: ['Trips'] } } }] } }
let wide = true
vi.doMock('@tanstack/react-router', () => ({
  useRouter: () => router,
  Link: ({ children, onClick }: { children: React.ReactNode; onClick: React.MouseEventHandler }) => (
    <a href="#x" onClick={onClick}>
      {children}
    </a>
  ),
}))
vi.doMock('#/hooks/use-open-note', () => ({ useOpenNote: () => openNote }))
vi.doMock('#/lib/viewport', () => ({ isWide: () => wide }))
const { NoteListLink } = await import('#/components/NoteListLink')
const { exitFull, listName } = await import('#/lib/note-list')

describe('the list a note was opened from', () => {
  it('has its name, a folder’s as written; other pages have none', () => {
    const folders = ['Trips', 'Trips/Road Bike']
    const names = ['/recent', '/starred', '/folders', '/folders/', '/folders/trips/road-bike', '/tags/sport/cycling', '/tags', '/channels/football'].map((p) => listName(p, folders))
    expect(names).toEqual(['Recent', 'Starred', 'All notes', 'All notes', 'Road Bike', '#sport/cycling', undefined, undefined])
  })
})

describe('Exit full', () => {
  it('goes back to the page the note was beside, else opens it beside its folder’s list', () => {
    const go = vi.fn()
    const at = (state: object) => ({ ...router, history: { go, location: { ...router.history.location, state } } }) as never
    exitFull(at({ beside: true, overlay: 1 }), { id: 'Trips/Rail Trip', folder: 'Trips' })
    expect(go).toHaveBeenCalledExactlyOnceWith(-2)
    router.navigate.mockClear()
    exitFull(at({}), { id: 'Trips/Rail Trip', folder: 'Trips' })
    expect(router.navigate).toHaveBeenCalledExactlyOnceWith({ to: '/folders/$', params: { _splat: 'trips' }, search: { side: 'trips/rail-trip' } })
  })
})

describe('a note in a list', () => {
  beforeEach(() => {
    wide = true
    openNote.mockClear()
    router.navigate.mockClear()
    document.body.innerHTML = ''
    render(<NoteListLink id="Trips/Rail Trip">Rail Trip</NoteListLink>)
  })

  it('opens beside the list, and in full on the second click, wherever that lands', () => {
    fireEvent.click(screen.getByText('Rail Trip'), { detail: 1 })
    expect(openNote.mock.calls[0][0]).toBe('trips/rail-trip')
    expect(router.navigate).not.toHaveBeenCalled()
    fireEvent.click(document.body, { detail: 2 })
    expect(router.navigate).toHaveBeenCalledExactlyOnceWith({ to: '/notes/$', params: { _splat: 'trips/rail-trip' }, search: {}, hash: undefined, state: { beside: true, list: 'Starred' } })
  })

  it('is a plain link on a phone, and for a new tab', () => {
    expect(fireEvent.click(screen.getByText('Rail Trip'), { detail: 1, ctrlKey: true })).toBe(true)
    wide = false
    expect(fireEvent.click(screen.getByText('Rail Trip'), { detail: 1 })).toBe(true)
    expect(openNote).not.toHaveBeenCalled()
  })
})
