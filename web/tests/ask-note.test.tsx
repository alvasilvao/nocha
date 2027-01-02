// @vitest-environment happy-dom
// Asking an agent about a note, beside it (lib/ask-note.ts, components/threads/NewThread.tsx).
import { root, server, toast } from './ui'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { NewThread } from '#/components/threads/NewThread'
import { aboutNote, linkable, reachOf, sideThread, threadSide } from '#/lib/ask-note'
import { DM_CHANNEL } from '#/lib/dm'
import { setKeptText } from '#/lib/kept-text'
import { openSession } from '#/lib/note-sessions'

vi.mock('#/components/CaptureButton', () => ({ CaptureButton: () => 'Mic' }))

const NOTE = { id: 'People/Sofia', title: 'Sofia' }
const onAsked = vi.fn()
const show = () => render(<NewThread channel={DM_CHANNEL} who={{ label: 'Nocha', icon: '' }} about={NOTE} onClose={vi.fn()} onAsked={onAsked} />)
const write = (value: string) => fireEvent.change(screen.getByRole('textbox'), { target: { value } })
const send = () => fireEvent.click(screen.getByRole('button', { name: 'Ask' }))

beforeEach(() => {
  setKeptText(`ask-note:${NOTE.id}`, '')
  onAsked.mockReset()
  root.channels = [{ id: DM_CHANNEL, dm: { label: 'Nocha', icon: '' } }]
  server.ask.mockResolvedValue({ id: 12, error: null })
})

it('a thread goes in ?side and comes back; anything else there isn’t one', () => {
  expect([sideThread(threadSide(12)), sideThread(threadSide('new'))]).toEqual([12, 'new'])
  for (const s of ['thread:', 'thread:0', 'thread:x', 'thread:1/2', 'people/sofia', 'file:a.pdf']) expect(sideThread(s)).toBeNull()
})

it('a link can’t hold every name', () => {
  expect(['People/Sofia', 'a#b', 'a]b', 'a|b', 'a\nb', ''].map(linkable)).toEqual([true, false, false, false, false, false])
  expect(aboutNote('People/Sofia', 'Hi')).toBe('About [[People/Sofia]]\n\nHi')
})

it('what an agent may do with a note, from its DM’s access in words', () => {
  const dm = (all_notes: boolean, reads: string, writes: string) => reachOf({ all_notes, reads, writes }, 'People/Sofia')
  expect(dm(true, 'all your notes', 'all your notes')).toEqual({ reads: true, writes: true })
  expect(dm(true, 'all your notes', 'Daily/')).toEqual({ reads: true, writes: false })
  expect(dm(false, 'Daily/, People/', 'People/')).toEqual({ reads: true, writes: true })
  expect(dm(false, 'Trips, 2026/, People/Sofia.md/', '')).toEqual({ reads: true, writes: false })
  expect(dm(false, 'Peo/', '')).toEqual({ reads: false, writes: false })
  expect(reachOf(null, 'People/Sofia')).toEqual({ reads: false, writes: false })
})

it('asks about the note, once what’s typed in it is saved', async () => {
  const flush = vi.fn(async () => {})
  const close = openSession({ id: NOTE.id, live: false, blocked: () => false, flush, settled: async () => {} })
  show()
  write('Add that they moved')
  send()
  await waitFor(() => expect(onAsked).toHaveBeenCalledWith(12))
  expect(server.ask).toHaveBeenCalledWith({ data: { text: 'Add that they moved', channel: DM_CHANNEL, about: NOTE.id, key: expect.any(String) } })
  expect(flush.mock.invocationCallOrder[0]).toBeLessThan(server.ask.mock.invocationCallOrder[0])
  close()
})

it('a note not saved yet isn’t asked about, and the words stay', async () => {
  const close = openSession({ id: NOTE.id, live: false, blocked: () => true, flush: async () => {}, settled: async () => {} })
  show()
  write('Add that they moved')
  send()
  await waitFor(() => expect(toast.error).toHaveBeenCalled())
  expect(server.ask).not.toHaveBeenCalled()
  expect(screen.getByRole<HTMLTextAreaElement>('textbox').value).toBe('Add that they moved')
  close()
})

it('an agent that can’t see the note says so, and isn’t asked', async () => {
  server.getNoteReach.mockResolvedValue({ [DM_CHANNEL]: { reads: false, writes: false } })
  show()
  await screen.findByText(/Nocha can’t see this note/)
  write('Hi')
  send()
  expect(server.ask).not.toHaveBeenCalled()
})
