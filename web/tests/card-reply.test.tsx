// @vitest-environment happy-dom
// Reply on a card of Catch up (components/threads/CardReply.tsx).
import { message, server, toast } from './ui'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { MessageItem } from '#/components/MessageItem'
import { CardReply } from '#/components/threads/CardReply'

vi.mock('#/components/CaptureButton', () => ({ CaptureButton: () => 'Mic' }))

const thread = { channel: { id: 'italian', name: 'italian', icon: '🇮🇹' }, post: message(), replies: [], lastReadId: 0, canReply: true, botAnswers: true, answering: null, unanswered: null, draft: 'Ciao', mentionable: [] }
const show = () => {
  const open = vi.fn()
  render(<MessageItem m={message()} onOpenThread={open} reply={<CardReply postId={7} onOpenThread={open} />} />)
  return open
}
const reply = () => fireEvent.click(screen.getAllByRole('button', { name: 'Reply' })[0])
const box = () => screen.findByPlaceholderText<HTMLTextAreaElement>('Reply…')

it('opens the box with the draft, sends from the card, and never opens the thread by itself', async () => {
  server.getThread.mockResolvedValue(thread)
  server.postReply.mockResolvedValue({ id: 8, error: null })
  const open = show()
  reply()
  const ta = await box()
  expect(ta.value).toBe('Ciao')
  expect(document.activeElement).toBe(ta)
  fireEvent.click(ta.parentElement!)
  fireEvent.change(ta, { target: { value: 'Ciao, grazie' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  await screen.findByRole('status')
  expect(server.postReply).toHaveBeenCalledWith({ data: { postId: 7, text: 'Ciao, grazie' } })
  expect(screen.queryByPlaceholderText('Reply…')).toBeNull()
  expect(open).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Open thread' }))
  expect(open).toHaveBeenCalledOnce()
})

it('a reply that couldn’t go stays in the box', async () => {
  server.getThread.mockResolvedValue({ ...thread, botAnswers: false })
  server.postReply.mockRejectedValue(new Error('No'))
  show()
  reply()
  const ta = await box()
  expect(screen.getByText(/nobody answers here/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  await waitFor(() => expect(toast.error).toHaveBeenCalled())
  expect(ta.value).toBe('Ciao')
})
