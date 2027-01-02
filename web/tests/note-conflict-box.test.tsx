// @vitest-environment happy-dom
// A draft that can't be merged with its note: what says so names the note and goes to its two versions.
import { pressToast, server, toast } from './ui'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { draftKey } from '#/lib/note-sessions'

vi.doMock('#/components/NoteText', () => ({ NoteText: () => null }))
vi.doMock('#/components/NoteLinkMenu', () => ({ NoteLinkMenu: ({ children }: { children: React.ReactNode }) => children }))
const { NoteBody, useNoteSession } = await import('#/components/NoteSession')

const note = { id: 'Daily/2020-12-31', title: '2020-12-31', body: 'theirs', hash: 'new', at: 2 }
const Note = () => <NoteBody s={useNoteSession(note)} autoFocus={false} />

function open() {
  localStorage.setItem(draftKey(note.id), JSON.stringify({ base: 'old', baseBody: 'was', body: 'mine' }))
  server.reportNoteConflict.mockResolvedValue(undefined)
  server.saveNoteBody.mockResolvedValue({ ok: true, id: note.id, body: 'mine', hash: 'h3', at: 3 })
  render(<Note />)
}

test('the toast names the day, stays, and goes to the two versions', () => {
  open()
  expect(toast.mock.lastCall![0]).toBe('“Thu 31 Dec 2020” has two versions')
  expect(toast.mock.lastCall![1].duration).toBe(Infinity)
  const show = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {})
  pressToast()
  expect((show.mock.contexts[0] as Element).textContent).toContain('Keep mine')
  show.mockRestore()
})

test('a version chosen: the toast goes, and the draft doesn’t come back', () => {
  open()
  fireEvent.click(screen.getByRole('button', { name: 'Use the file’s version' }))
  expect(toast.dismiss).toHaveBeenCalledWith(`conflict:${note.id}`)
  expect(screen.queryByText('Keep mine')).toBeNull()
  expect(localStorage.getItem(draftKey(note.id))).toBeNull()
  expect(server.saveNoteBody).not.toHaveBeenCalled()
})

test('mine kept: it is saved over the file’s', () => {
  open()
  fireEvent.click(screen.getByRole('button', { name: 'Keep mine' }))
  expect(server.saveNoteBody.mock.lastCall![0].data).toMatchObject({ body: 'mine', baseHash: 'new' })
})

test('the box says what differs, each line once', async () => {
  const { VersionDiff } = await import('#/components/VersionDiff')
  const { container } = render(<VersionDiff mine={'same\n- [ ] only mine\n- we had a nice lunch in Ferrara'} file={'same\n- [ ] new elsewhere, unlike it\n- we had a very nice lunch in Ferrara'} />)
  expect([...container.querySelectorAll('section')].map((g) => g.textContent)).toEqual([
    'Only in yours (1)- [ ] only mine',
    'Only in the file (1)- [ ] new elsewhere, unlike it',
    'Worded differently (1)Yours: - we had a nice lunch in FerraraFile: - we had a very nice lunch in Ferrara',
  ])
})

test('nothing of mine missing from the file, or only order: it says so', async () => {
  const { VersionDiff } = await import('#/components/VersionDiff')
  render(<VersionDiff mine="a" file={'a\nb'} />)
  expect(screen.getByText(/Every line of yours is in the file’s version too/)).toBeTruthy()
  render(<VersionDiff mine={'a\nb'} file={'b\n\na'} />)
  expect(screen.getByText(/Only the order/)).toBeTruthy()
})
