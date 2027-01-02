// @vitest-environment happy-dom
// Reply on a card of Catch up (components/threads/CardReply.tsx).
import { message, server, toast } from './ui'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { MessageItem } from '#/components/MessageItem'
import { CardReply, CardReplyBar, ChannelReplyBar } from '#/components/threads/CardReply'

vi.mock('#/components/CaptureButton', () => ({ CaptureButton: () => 'Mic' }))

const thread = { channel: { id: 'italian', name: 'italian', icon: '🇮🇹' }, post: message(), title: 'Lesson 12', replies: [], lastReadId: 0, canReply: true, botAnswers: true, answers: 'Italian', answering: null, unanswered: null, plan: null, draft: 'Ciao', mentionable: [] }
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
  expect(server.postReply).toHaveBeenCalledWith({ data: { postId: 7, text: 'Ciao, grazie', key: expect.any(String) } })
  expect(screen.queryByPlaceholderText('Reply…')).toBeNull()
  expect(open).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Open thread' }))
  expect(open).toHaveBeenCalledOnce()
})

it('a reply that couldn’t go stays in the box', async () => {
  server.getThread.mockResolvedValue({ ...thread, botAnswers: false, answers: null })
  server.postReply.mockRejectedValue(new Error('No'))
  show()
  reply()
  const ta = await box()
  expect(screen.getByText(/Write it down here/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  await waitFor(() => expect(toast.error).toHaveBeenCalled())
  expect(ta.value).toBe('Ciao')
})

it('one post on the card: the box is there from the start, without the cursor, and stays after sending', async () => {
  server.getThread.mockResolvedValue(thread)
  server.postReply.mockResolvedValue({ id: 8, error: null })
  render(<CardReplyBar postId={7} onOpenThread={vi.fn()} />)
  const ta = await box()
  expect(ta.value).toBe('Ciao')
  expect(document.activeElement).not.toBe(ta)
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  await screen.findByRole('status')
  expect((await box()).value).toBe('')
})

it('the page came with its thread: the box is there at once, offline too, and takes a newer draft', async () => {
  server.getThread.mockRejectedValueOnce(new TypeError('Failed to fetch'))
  const page = render(<CardReplyBar postId={7} loaded={thread} onOpenThread={vi.fn()} />)
  const value = () => screen.getByPlaceholderText<HTMLTextAreaElement>('Reply…').value
  expect(value()).toBe('Ciao')
  await new Promise((r) => setTimeout(r, 20))
  expect(value()).toBe('Ciao')
  page.unmount()
  server.getThread.mockResolvedValue({ ...thread, draft: 'Ciao, grazie' })
  render(<CardReplyBar postId={7} loaded={thread} onOpenThread={vi.fn()} />)
  await waitFor(() => expect(value()).toBe('Ciao, grazie'))
  expect(server.saveThreadDraft).not.toHaveBeenCalled()
})

it('one post, offline: the Reply button instead', async () => {
  server.getThread.mockRejectedValue(new TypeError('Failed to fetch'))
  render(<CardReplyBar postId={7} onOpenThread={vi.fn()} />)
  expect(await screen.findByRole('button', { name: 'Reply' })).toBeTruthy()
})

it('a channel: names its last post, and stays with it while I write though a newer one comes', async () => {
  server.getThread.mockImplementation(async ({ data }: { data: number }) => ({ ...thread, draft: null, post: message({ id: data }), title: `Lesson ${data}` }))
  server.postReply.mockResolvedValue({ id: 20, error: null })
  const { rerender } = render(<ChannelReplyBar lastId={7} onOpenThread={vi.fn()} />)
  expect(await screen.findByText('Reply to “Lesson 7”')).toBeTruthy()
  rerender(<ChannelReplyBar lastId={8} onOpenThread={vi.fn()} />)
  await screen.findByText('Reply to “Lesson 8”')
  fireEvent.change(await box(), { target: { value: 'About 8' } })
  rerender(<ChannelReplyBar lastId={9} onOpenThread={vi.fn()} />)
  expect(screen.getByText('Reply to “Lesson 8”')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  await screen.findByText('Reply to “Lesson 9”')
  expect(server.postReply).toHaveBeenCalledWith({ data: { postId: 8, text: 'About 8', key: expect.any(String) } })
})

it('a post with its reply box on the page doesn’t offer Reply again, but still says how many replies', () => {
  const info = { replies: 0, unread: 0, lastAt: null, answering: null, botAnswers: true }
  const post = (replies: number, replyBoxed: boolean) => (
    <MessageItem m={message({ thread: { ...info, replies } as never })} onOpenThread={vi.fn()} replyBoxed={replyBoxed} />
  )
  const { rerender } = render(post(0, false))
  expect(screen.getByRole('button', { name: 'Reply' })).toBeTruthy()
  rerender(post(0, true))
  expect(screen.queryByRole('button', { name: 'Reply' })).toBeNull()
  rerender(post(2, true))
  expect(screen.getByRole('button', { name: '2 replies' })).toBeTruthy()
})
