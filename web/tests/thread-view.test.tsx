// @vitest-environment happy-dom
// A thread (components/Thread.tsx): read as it's seen, the reply box and its draft, and the answer on its way.
import { aside } from '#/lib/server-fetch'
import { enqueue, longPress, message, root, router, server, toast } from './ui'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ListWithThread } from '#/components/ListWithThread'
import { ThreadView } from '#/components/Thread'
import type { ThreadPage } from '#/functions/threads'

// The reply box's mic (tests/capture.test.tsx).
vi.mock('#/components/CaptureButton', () => ({ CaptureButton: () => 'Mic' }))

type Reply = ThreadPage['replies'][number]
const reply = (id: number, over: Partial<Reply> = {}): Reply => ({ ...message({ id, isReply: true, html: `<p>Reply ${id}</p>`, createdAt: message().createdAt + id * 60_000 }), failedReply: null, ...over })
const mine = (id: number, over: Partial<Reply> = {}) => reply(id, { author: 'me', authorName: 'Me', ...over })
const page = (over: Partial<ThreadPage> = {}): ThreadPage => ({
  channel: { id: 'italian', name: 'italian', icon: '🇮🇹' },
  post: message(),
  title: 'Buongiorno',
  replies: [],
  lastReadId: 0,
  canReply: true,
  botAnswers: true,
  answers: 'Italian',
  answering: null,
  unanswered: null,
  plan: null,
  planAction: null,
  draft: null,
  mentionable: [],
  ...over,
})
const show = (over: Partial<ThreadPage> = {}, onClose = vi.fn()) => ({ onClose, ...render(<ThreadView data={page(over)} onClose={onClose} />) })
const box = () => screen.getByPlaceholderText<HTMLTextAreaElement>('Reply…')
const type = (value: string) => fireEvent.change(box(), { target: { value } })
const send = () => fireEvent.click(screen.getByRole('button', { name: 'Send' }))
const DRAFT = 'nocha:thread-draft:7'

describe('reading it', () => {
  it('is read up to its last reply, once', async () => {
    server.setThreadRead.mockResolvedValue(undefined)
    const { rerender } = show({ replies: [reply(8), reply(9)] })
    await waitFor(() => expect(server.setThreadRead).toHaveBeenCalledWith({ data: { postId: 7, lastReadId: 9 }, fetch: aside }))
    expect(server.threadShown).toHaveBeenCalledWith({ data: 7, fetch: aside })
    rerender(<ThreadView data={page({ replies: [reply(8), reply(9)] })} onClose={vi.fn()} />)
    expect(server.setThreadRead).toHaveBeenCalledOnce()
    rerender(<ThreadView data={page({ replies: [reply(8), reply(9), reply(10)] })} onClose={vi.fn()} />)
    await waitFor(() => expect(server.setThreadRead).toHaveBeenLastCalledWith({ data: { postId: 7, lastReadId: 10 }, fetch: aside }))
  })

  it('opening a saved thread offline quietly handles the automatic read receipt', async () => {
    server.setThreadRead.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    show({ replies: [reply(8)] })
    await screen.findByText('Reply 8')
    expect(server.setThreadRead).toHaveBeenCalledOnce()
    expect(toast).not.toHaveBeenCalled()
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('nothing new: nothing to mark', () => {
    show({ replies: [reply(8)], lastReadId: 8 })
    expect(server.setThreadRead).not.toHaveBeenCalled()
  })

  it('Mark unread from here, on answers and what’s before them', async () => {
    show({ replies: [reply(8), mine(9)], lastReadId: 9 })
    longPress(screen.getByText('Reply 9'))
    expect(within(await screen.findByRole('dialog')).queryByText('Mark unread from here')).toBeNull()
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    longPress(screen.getByText('Reply 8'))
    fireEvent.click(within(await screen.findByRole('dialog')).getByText('Mark unread from here'))
    await waitFor(() => expect(enqueue).toHaveBeenCalledWith({ kind: 'thread-read', postId: 7, read: false, from: 8 }))
    expect(toast).toHaveBeenCalledWith('Thread marked unread')
  })

  it('Escape closes a side thread from the list or reply box, only on wide screens', () => {
    const media = vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: false } as MediaQueryList)
    router.history.replace.mockClear()
    const { unmount } = render(<ListWithThread open thread={page()} name="Threads" listHref="/threads">List</ListWithThread>)
    fireEvent.keyDown(document, { key: 'Escape' })
    media.mockReturnValue({ matches: true } as MediaQueryList)
    fireEvent.keyDown(document, { key: 'Escape', shiftKey: true })
    expect(router.history.replace).not.toHaveBeenCalled()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(router.history.replace).toHaveBeenCalledWith('/threads', expect.anything())
    fireEvent.keyDown(box(), { key: 'Escape' })
    unmount()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(router.history.replace).toHaveBeenCalledTimes(2)
    media.mockRestore()
  })

  it('closes, and shows its channel', () => {
    const { onClose } = show()
    fireEvent.click(screen.getByRole('button', { name: 'Close thread' }))
    expect(onClose).toHaveBeenCalledOnce()
    expect(screen.queryByRole('link', { name: 'DM Italian' })).toBeNull()
    expect(screen.getByRole('link', { name: '~italian' }).getAttribute('href')).toBe('/channels/italian?at=7#m7')
  })

  it('has a ⋯ on top: the thread’s own link, and its post’s to-do and reminder', async () => {
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    show({ replies: [reply(8)], lastReadId: 8 })
    const open = async () => {
      vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true, addEventListener() {}, removeEventListener() {} } as unknown as MediaQueryList)
      fireEvent.click(screen.getByRole('button', { name: 'Actions for this thread' }))
      return within(await screen.findByRole('dialog'))
    }
    const menu = await open()
    for (const name of ['Open in ~italian', 'Add to To-do', 'Remind me']) expect(menu.getByText(name)).toBeTruthy()
    fireEvent.click(menu.getByText('Copy link'))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${location.origin}/channels/italian/7`))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    fireEvent.click((await open()).getByText('Mark unread'))
    await waitFor(() => expect(enqueue).toHaveBeenCalledWith({ kind: 'thread-read', postId: 7, read: false }))
    vi.restoreAllMocks()
  })

  it('uses the owner of a job and recognizes replies authored with a DM id', () => {
    root.jobDms = { 'study-italian': 'dm-tutor' }
    root.channels = [
      { id: 'dm-tutor', dm: { label: 'Tutor', icon: '🎓' } },
      { id: 'dm-nocha', dm: { label: 'Nocha', icon: '🟧' } },
    ]
    show({
      post: message({ author: 'study-italian', authorName: 'Tutor' }),
      replies: [reply(8, { author: 'dm-nocha', authorName: 'Nocha' })],
    })
    expect(screen.getByText('Tutor').closest('a')?.getAttribute('href')).toBe('/dms/tutor')
    expect(screen.getByText('Nocha').closest('a')?.getAttribute('href')).toBe('/dms/nocha')
  })

  it('links the channel to the post and the agent bylines to a separate DM', () => {
    root.channels = [{ id: 'dm-scout', dm: { label: 'Scout', icon: '🔭' } }]
    root.jobDms = { scout: 'dm-scout' }
    const scout = { author: 'scout', authorName: 'Scout' }
    show({
      channel: { id: 'scout', name: 'scout', icon: '🔭' },
      post: message({ ...scout, id: 481, look: 'entry' }),
      replies: [mine(492), reply(493, scout)],
    })
    expect(screen.getByRole('link', { name: '~scout' }).getAttribute('href')).toBe('/channels/scout?at=481#m481')
    const links = screen.getAllByRole('link', { name: 'DM Scout' })
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/dms/scout', '/dms/scout', '/dms/scout'])
    expect(screen.getByText('Me').closest('a')).toBeNull()
  })
})

describe('the reply box', () => {
  it('sends what’s typed and empties; an error in the answer is said', async () => {
    server.postReply.mockResolvedValue({ id: 8, error: 'Couldn’t start the answer' })
    show()
    type('  Ciao!  ')
    send()
    await waitFor(() => expect(box().value).toBe(''))
    expect(server.postReply).toHaveBeenCalledExactlyOnceWith({ data: { postId: 7, text: 'Ciao!', key: expect.any(String) } })
    expect(toast.error).toHaveBeenCalledWith('Couldn’t start the answer')
    expect(router.invalidate).toHaveBeenCalled()
    expect(localStorage.getItem(DRAFT)).toBeNull()
  })

  it('keeps what’s typed when it couldn’t be sent', async () => {
    server.postReply.mockRejectedValue(new Error('no'))
    show()
    type('Ciao!')
    send()
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('no'))
    expect(box().value).toBe('Ciao!')
    await waitFor(() => expect(server.saveThreadDraft).toHaveBeenCalledWith({ data: { postId: 7, text: 'Ciao!' } }))
  })

  it('what’s typed while it goes out stays', async () => {
    let sent = (_: unknown) => {}
    server.postReply.mockReturnValue(new Promise((r) => (sent = r)))
    show()
    type('Ciao!')
    send()
    await waitFor(() => expect(server.postReply).toHaveBeenCalled())
    type('Ciao! And you?')
    await act(async () => sent({ id: 8, error: null }))
    await waitFor(() => expect(box().value).toBe('And you?'))
  })

  it('a draft waits here, then is saved in Nocha', async () => {
    show()
    type('Later')
    expect(localStorage.getItem(DRAFT)).toBe('Later')
    expect(server.saveThreadDraft).not.toHaveBeenCalled()
    await waitFor(() => expect(server.saveThreadDraft).toHaveBeenCalledExactlyOnceWith({ data: { postId: 7, text: 'Later' } }), { timeout: 2000 })
    await waitFor(() => expect(localStorage.getItem(DRAFT)).toBeNull())
  })

  it('closing saves it at once; not reached, it waits here for next time', async () => {
    server.saveThreadDraft.mockRejectedValue(new Error('Failed to fetch'))
    const { unmount } = show()
    type('Later')
    unmount()
    // Not when the pause after typing (0.8 s) is over.
    await waitFor(() => expect(server.saveThreadDraft).toHaveBeenCalledOnce(), { timeout: 300 })
    show()
    expect(box().value).toBe('Later')
  })

  it('takes a draft typed on another device, unless something’s typed here', () => {
    const { rerender } = show({ draft: 'one' })
    expect(box().value).toBe('one')
    rerender(<ThreadView data={page({ draft: 'two' })} onClose={vi.fn()} />)
    expect(box().value).toBe('two')
    type('mine')
    rerender(<ThreadView data={page({ draft: 'three' })} onClose={vi.fn()} />)
    expect(box().value).toBe('mine')
  })

  it('opened from an item, it quotes it, once', () => {
    sessionStorage.setItem('nocha:thread-quote:7', '1 · Greetings')
    show()
    expect(box().value).toBe('> ### 1 · Greetings\n')
    expect(sessionStorage.length).toBe(0)
  })

  it('@ lists the agents that can be asked, and picking one names it', () => {
    show({ mentionable: [{ id: 'tutor', label: 'Tutor', icon: '🎓' }, { id: 'coach', label: 'Coach', icon: '🏋️' }] })
    expect(screen.getByText(/Type @ to ask another agent/)).toBeTruthy()
    type('Ask @tu')
    const options = within(screen.getByRole('listbox', { name: 'Agents' })).getAllByRole('option')
    expect(options.map((o) => o.textContent)).toEqual([expect.stringContaining('🎓 Tutor')])
    fireEvent.click(options[0])
    expect(box().value).toBe('Ask @Tutor ')
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('isn’t there where no reply is taken', () => {
    show({ canReply: false })
    expect(screen.queryByPlaceholderText('Reply…')).toBeNull()
  })
})

describe('the answer', () => {
  const answering = { replyId: 8, state: 'running' as const, startedAt: Date.now() - 65_000, steps: ['Reading', 'Writing'] }

  it('on its way: who, how long, its steps, and Stop', async () => {
    show({ replies: [mine(8)], answering })
    expect(screen.getByText(/Italian is answering…/).textContent).toMatch(/1:0\d/)
    expect(screen.getAllByRole('listitem').map((l) => l.textContent)).toEqual(['Reading', 'Writing'])
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }))
    await waitFor(() => expect(router.invalidate).toHaveBeenCalled())
    expect(server.stopAnswer).toHaveBeenCalledWith({ data: 8 })
  })

  it('from an agent asked with @: that one’s name', () => {
    show({ replies: [mine(8)], answering: { ...answering, who: 'Tutor' } })
    expect(screen.getByText(/Tutor is answering…/)).toBeTruthy()
  })

  it('waiting for a slot', () => {
    show({ replies: [mine(8)], answering: { ...answering, state: 'queued', steps: [] } })
    expect(screen.getByText('Waiting for a free slot…')).toBeTruthy()
  })

  it('that didn’t come or failed can be tried again', async () => {
    const { rerender } = show({ replies: [mine(8)], unanswered: 8 })
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(server.retryAnswer).toHaveBeenCalledWith({ data: 8 }))
    server.retryAnswer.mockRejectedValue(new Error('no runner'))
    rerender(<ThreadView data={page({ replies: [mine(8), reply(9, { failedReply: 8 })] })} onClose={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('no runner'))
  })

  it('no replies yet: who will answer, if anyone', () => {
    const { rerender } = show()
    expect(screen.getByText(/Italian remembers how it made this/)).toBeTruthy()
    rerender(<ThreadView data={page({ botAnswers: false, answers: null })} onClose={vi.fn()} />)
    expect(screen.getByText(/Write it down here/)).toBeTruthy()
    rerender(<ThreadView data={page({ botAnswers: false, answers: 'Nocha' })} onClose={vi.fn()} />)
    expect(screen.getByText(/Nocha will answer/)).toBeTruthy()
    root.channels = [{ id: 'dm:tutor', dm: { label: 'Tutor', icon: '🎓' } }]
    rerender(<ThreadView data={page({ channel: { id: 'dm:tutor', name: 'tutor', icon: '🎓' }, post: message({ author: 'me' }), answers: 'Tutor' })} onClose={vi.fn()} />)
    expect(screen.getByText(/Tutor will answer/)).toBeTruthy()
  })

  it('says where the post was updated among the replies', () => {
    const post = message({ createdAt: message().createdAt + 9.5 * 60_000 })
    show({ post, replies: [reply(9), reply(10)] })
    const text = document.body.textContent!
    const at = text.indexOf('Post updated')
    expect(text.indexOf('Reply 9')).toBeLessThan(at)
    expect(at).toBeLessThan(text.indexOf('Reply 10'))
  })
})

describe('a day of the Journal', () => {
  const daily = { id: 'daily', name: 'daily', icon: '📓' }
  const day = message({ look: 'day', author: 'me', authorName: 'Me', noteId: 'Daily/2026-01-05', noteBody: '- 20:27 packing', noteHash: 'h', html: '<ul><li>packing</li></ul>' })

  it('is a page led by its day, read only, with no name; my reply right after it has mine', () => {
    show({ channel: daily, post: day, replies: [mine(8)] })
    expect(screen.getByRole('heading', { level: 3, name: day.day })).toBeTruthy()
    expect(screen.queryByLabelText(/^Editor/)).toBeNull()
    // Its note's text, drawn as in the Journal.
    expect(screen.getByLabelText('Day Daily/2026-01-05').textContent).toBe('- 20:27 packing')
    expect(screen.getAllByText('Me')).toHaveLength(1)
  })

  it('any other post is a message', () => {
    show({ channel: daily, post: { ...day, look: 'chat', noteId: 'Daily/Ideas' } })
    expect(screen.queryByLabelText(/^Day/)).toBeNull()
    expect(screen.getByText('Me')).toBeTruthy()
  })
})

it('a channel’s post is led by its heading, as in its feed; the bot’s answer right after it has its name', () => {
  const post = message({ look: 'entry', html: '<h1>Buongiorno</h1><p>Ciao</p>' })
  const { unmount } = show({ post, replies: [reply(8)] })
  const [entry, answer] = document.querySelectorAll('article')
  expect(entry.textContent!.indexOf('Buongiorno')).toBeLessThan(entry.textContent!.indexOf(post.authorName))
  expect(answer.textContent).toContain(post.authorName)
  unmount()
})

it('Create project under the plan waiting for my yes accepts that plan, once, and keeps what I’m typing', async () => {
  server.acceptPlan.mockResolvedValue({ id: 10, error: null })
  show({ replies: [reply(8), reply(9)], plan: 9, planAction: 'Create project', draft: 'Maybe later' })
  const button = screen.getByRole('button', { name: 'Create project' })
  fireEvent.click(button)
  fireEvent.click(button)
  await waitFor(() => expect(server.acceptPlan).toHaveBeenCalledWith({ data: { postId: 7, plan: 9 } }))
  expect(server.acceptPlan).toHaveBeenCalledOnce()
  expect(box().value).toBe('Maybe later')
})

it('says what the yes does under a job’s script', () => {
  show({ replies: [reply(8), reply(9)], plan: 9, planAction: 'Use script' })
  expect(screen.getByRole('button', { name: 'Use script' })).toBeTruthy()
})

it('has no Create project without a plan waiting', () => {
  show({ replies: [reply(8)] })
  expect(screen.queryByRole('button', { name: 'Create project' })).toBeNull()
})
