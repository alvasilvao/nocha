// @vitest-environment happy-dom
// A message (components/MessageItem.tsx): what its menu, its toolbar and a click on it do, what shows at
// once, and what's taken back when Nocha says no.
import { enqueue, longPress, message, pressToast, router, server, toast } from './ui'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MessageItem } from '#/components/MessageItem'
import { byDay, continues, placeIn } from '#/components/messages/days'
import type { Message } from '#/functions/messages'
import { isSaved, setSavedUrls } from '#/lib/read-later'

type Props = Omit<React.ComponentProps<typeof MessageItem>, 'm'>
const show = (over: Partial<Message> = {}, props: Props = {}) => render(<MessageItem m={message(over)} {...props} />)
const article = () => screen.getByRole('article')
const button = (name: string | RegExp) => screen.getByRole('button', { name })
/** The phone's menu, opened by holding `el`. */
async function sheet(el: Element = screen.getByText('Buongiorno')) {
  longPress(el)
  return within(await screen.findByRole('dialog'))
}
const lines = (menu: { getAllByRole: (role: string) => HTMLElement[] }) => menu.getAllByRole('button').map((b) => b.textContent).filter((t) => t && !/^\p{Extended_Pictographic}/u.test(t))
const thread = (over: Partial<NonNullable<Message['thread']>> = {}) => ({ canReply: true, botAnswers: true, question: false, replies: 0, lastAt: null, unread: 0, answering: null, ...over })

const ITEMS = '<h1>Lesson</h1><p>Intro</p><h3>1 · Greetings</h3><p>Say <a href="https://www.example.com/ciao">ciao</a></p><p>Twice</p>'

describe('the menu', () => {
  it('a long-press opens it, its lines in their order', async () => {
    show({ noteId: 'Jobs/Italian/2026-01-05' }, { onOpenThread: vi.fn(), actions: [{ label: 'Hide', onSelect: vi.fn() }] })
    const menu = await sheet()
    expect(menu.getByText('Italian · 07:30')).toBeTruthy()
    expect(lines(menu)).toEqual(['Reply in thread', 'Add to To-do', 'Remind me…', 'Save as note', 'Copy text', 'Select textto quote it', 'Copy link to message', 'Open as note', 'Hide'])
  })

  it('a reply takes no thread and no reminder', async () => {
    show({ isReply: true }, { onOpenThread: vi.fn() })
    expect(lines(await sheet())).toEqual(['Add to To-do', 'Save as note', 'Copy text', 'Select textto quote it', 'Copy link to message'])
  })

  it('on an item and a link: theirs first, then the message’s', async () => {
    show({ html: ITEMS, thread: thread() }, { onOpenThread: vi.fn() })
    const menu = await sheet(screen.getByText('ciao'))
    expect(menu.getAllByText('example.com').length).toBeGreaterThan(0)
    expect(menu.getByText('“Greetings”')).toBeTruthy()
    expect(menu.getByText('Message')).toBeTruthy()
    expect(lines(menu).slice(0, 6)).toEqual(['Open link', 'Save to Read later', 'Copy link address', 'To-do for this item', 'Ask about this item', 'Reply in thread'])
    expect(lines(menu)).not.toContain('Add to To-do')
    expect(lines(menu)).not.toContain('Copy link to message')
  })

  it('above the first item there’s no item', async () => {
    show({ html: ITEMS })
    expect(lines(await sheet(screen.getByText('Intro')))).toContain('Add to To-do')
  })

  it('a finger that moves scrolls: no menu', async () => {
    show()
    longPress(screen.getByText('Buongiorno'))
    fireEvent.pointerMove(article(), { pointerType: 'touch', clientX: 5, clientY: 40 })
    await new Promise((r) => setTimeout(r, 400))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('a right-click opens it at the pointer, without Select text', async () => {
    show()
    fireEvent.contextMenu(screen.getByText('Buongiorno'), { clientX: 50, clientY: 60 })
    const menu = within(await screen.findByRole('menu'))
    expect(menu.getByRole('menuitem', { name: 'Copy text' })).toBeTruthy()
    expect(menu.queryByRole('menuitem', { name: /Select text/ })).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('runs the page’s own line, and closes', async () => {
    const hide = vi.fn()
    show({}, { actions: [{ label: 'Hide', onSelect: hide }] })
    fireEvent.click((await sheet()).getByText('Hide'))
    await waitFor(() => expect(hide).toHaveBeenCalledOnce())
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('opens its note', async () => {
    show({ noteId: 'Jobs/Italian/2026-01-05' })
    fireEvent.click((await sheet()).getByText('Open as note'))
    await waitFor(() => expect(router.navigate).toHaveBeenCalledWith(expect.objectContaining({ to: '/notes/$' })))
  })

  it('Select text lets a long-press select, until a tap elsewhere', async () => {
    show()
    fireEvent.click((await sheet()).getByText('Select text'))
    await waitFor(() => expect(article().querySelector('.md[data-selecting]')).toBeTruthy())
    longPress(screen.getByText('Buongiorno'))
    await new Promise((r) => setTimeout(r, 400))
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.pointerDown(document.body)
    expect(article().querySelector('.md[data-selecting]')).toBeNull()
  })
})

describe('To-do', () => {
  it('is on at once, and Undo takes it off', async () => {
    server.setMessageTodo.mockResolvedValueOnce({ on: true }).mockResolvedValueOnce({ on: false })
    show()
    fireEvent.click(button('Add to To-do'))
    expect(button('Remove from To-do')).toBeTruthy()
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Added to To-do', expect.anything()))
    expect(server.setMessageTodo).toHaveBeenCalledWith({ data: { messageId: 7, item: null, on: true } })
    expect(router.invalidate).toHaveBeenCalled()
    pressToast()
    await waitFor(() => expect(button('Add to To-do')).toBeTruthy())
    expect(server.setMessageTodo).toHaveBeenLastCalledWith({ data: { messageId: 7, item: null, on: false } })
    expect(toast).toHaveBeenCalledOnce()
  })

  it('goes back when it fails', async () => {
    server.setMessageTodo.mockRejectedValue(new Error('disk full'))
    show()
    fireEvent.click(button('Add to To-do'))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Couldn't update To-do: disk full"))
    expect(button('Add to To-do')).toBeTruthy()
  })

  it('for one item, by its heading without its number', async () => {
    server.setMessageTodo.mockResolvedValue({ on: true })
    show({ html: ITEMS })
    fireEvent.click((await sheet(screen.getByText('Twice'))).getByText('To-do for this item'))
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Added to To-do', expect.objectContaining({ description: 'Greetings' })))
    expect(server.setMessageTodo).toHaveBeenCalledWith({ data: { messageId: 7, item: 'Greetings', on: undefined } })
  })
})

describe('reactions', () => {
  it('one from the menu is shown', async () => {
    show()
    fireEvent.click((await sheet()).getByRole('button', { name: 'React 🎉' }))
    expect(await screen.findByRole('button', { name: 'Remove reaction 🎉' })).toBeTruthy()
    expect(server.setReaction).toHaveBeenCalledExactlyOnceWith({ data: { messageId: 7, emoji: '🎉', on: true } })
  })

  it('pressing one takes it off at once', async () => {
    show({ reactions: ['🎉'] })
    fireEvent.click(button('Remove reaction 🎉'))
    expect(screen.queryByRole('button', { name: 'Remove reaction 🎉' })).toBeNull()
    expect(server.setReaction).toHaveBeenCalledExactlyOnceWith({ data: { messageId: 7, emoji: '🎉', on: false } })
    await waitFor(() => expect(router.invalidate).toHaveBeenCalled())
  })

  it('goes when Nocha refuses it', async () => {
    server.setReaction.mockRejectedValue(new Error('no'))
    show({ reactions: ['👍'] })
    fireEvent.click(button('Remove reaction 👍'))
    expect(screen.queryByRole('button', { name: 'Remove reaction 👍' })).toBeNull()
    await waitFor(() => expect(button('Remove reaction 👍')).toBeTruthy())
    expect(toast.error).toHaveBeenCalledWith("Couldn't react: no")
  })

  it('+ opens all of them', async () => {
    show({ reactions: ['👍'] })
    fireEvent.click(button('Add reaction'))
    expect(within(await screen.findByRole('dialog')).getByRole('button', { name: 'React 🐐' })).toBeTruthy()
  })
})

describe('Remind me', () => {
  beforeEach(() => void server.setReminder.mockResolvedValue({ was: null }))

  it('sets one, shows it, and Undo cancels it', async () => {
    show()
    const menu = await sheet()
    fireEvent.click(menu.getByText('Remind me…'))
    fireEvent.click(menu.getByText('Tomorrow morning'))
    await screen.findByRole('button', { name: 'Tomorrow 08:00' })
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Reminder set for tomorrow 08:00', expect.anything()))
    pressToast()
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Tomorrow 08:00' })).toBeNull())
    expect(server.setReminder).toHaveBeenLastCalledWith({ data: { messageId: 7, dueAt: null } })
  })

  it('one that failed isn’t shown', async () => {
    server.setReminder.mockRejectedValue(new Error('no'))
    show()
    const menu = await sheet()
    fireEvent.click(menu.getByText('Remind me…'))
    fireEvent.click(menu.getByText('Tomorrow morning'))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('no'))
    expect(screen.queryByRole('button', { name: 'Tomorrow 08:00' })).toBeNull()
  })

  it('one that’s due says so, and opens its choices', async () => {
    show({ reminder: { dueAt: Date.now() - 1000, due: true } })
    fireEvent.click(button('Reminder'))
    fireEvent.click(within(await screen.findByRole('dialog')).getByText('Cancel reminder'))
    await waitFor(() => expect(server.setReminder).toHaveBeenCalledWith({ data: { messageId: 7, dueAt: null } }))
    expect(toast).toHaveBeenCalledWith('Reminder cancelled', expect.anything())
  })
})

describe('Read later', () => {
  beforeEach(() => setSavedUrls([]))
  const url = 'https://www.example.com/ciao'
  const link = () => screen.getByText('ciao')

  it('marks the link, and Undo takes it off', async () => {
    show({ html: ITEMS })
    fireEvent.click((await sheet(link())).getByText('Save to Read later'))
    await waitFor(() => expect(isSaved(url)).toBe(true))
    expect(enqueue).toHaveBeenCalledWith({ kind: 'later-save', messageId: 7, url, on: true })
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Saved to Read later', expect.anything()))
    pressToast()
    await waitFor(() => expect(isSaved(url)).toBe(false))
  })

  it('offline, it’s kept on this device and says so', async () => {
    enqueue.mockResolvedValue('queued')
    show({ html: ITEMS })
    fireEvent.click((await sheet(link())).getByText('Save to Read later'))
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.stringContaining('Saved to Read later on this device'), expect.anything()))
    expect(isSaved(url)).toBe(true)
  })

  it('goes back when it fails', async () => {
    enqueue.mockRejectedValue(new Error('no'))
    setSavedUrls([url])
    show({ html: ITEMS })
    expect(isSaved(url)).toBe(true)
    fireEvent.click((await sheet(link())).getByText('Remove from Read later'))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Couldn't update Read later: no"))
    expect(isSaved(url)).toBe(true)
  })
})

describe('copying and keeping', () => {
  const clipboard = () => {
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    return writeText
  }

  it('its text, and a link to it', async () => {
    const writeText = clipboard()
    show()
    fireEvent.click(button('Copy text'))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Buongiorno'))
    fireEvent.click((await sheet()).getByText('Copy link to message'))
    await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(`${location.origin}/messages/7`))
    expect(toast).toHaveBeenLastCalledWith('Link copied', expect.anything())
  })

  it('Save as note says where it went', async () => {
    server.saveMessageNote.mockResolvedValueOnce({ ok: true, id: 'Inbox/Buongiorno' }).mockResolvedValueOnce({ ok: false, error: 'no room' })
    show()
    fireEvent.click((await sheet()).getByText('Save as note'))
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Saved in Inbox/Buongiorno', expect.anything()))
    fireEvent.click((await sheet()).getByText('Save as note'))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Couldn't save it: no room"))
  })
})

describe('its thread', () => {
  it('a click on the post opens it; on a link, a button or with a key it doesn’t', () => {
    const open = vi.fn()
    show({ html: ITEMS, thread: thread() }, { onOpenThread: open })
    fireEvent.click(screen.getByText('ciao'))
    fireEvent.click(button('Copy text'))
    fireEvent.click(screen.getByText('Intro'), { metaKey: true })
    expect(open).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('Intro'))
    expect(open).toHaveBeenCalledExactlyOnceWith()
  })

  it('💬 on an item asks about it, only where the bot answers', () => {
    const open = vi.fn()
    const { rerender } = show({ html: ITEMS, thread: thread() }, { onOpenThread: open })
    fireEvent.click(button(/^Ask about/))
    expect(open).toHaveBeenCalledExactlyOnceWith('1 · Greetings')
    rerender(<MessageItem m={message({ html: ITEMS, thread: thread({ botAnswers: false }) })} onOpenThread={open} />)
    expect(screen.queryByRole('button', { name: /^Ask about/ })).toBeNull()
  })

  it('its footer: replies and new ones, the answer on its way, or nothing', () => {
    const { rerender } = show({ thread: thread({ replies: 2, unread: 1 }) }, { onOpenThread: vi.fn() })
    expect(button(/2 replies.*1 new/)).toBeTruthy()
    const run = { replyId: 9, state: 'running' as const, startedAt: Date.now(), steps: ['Reading', 'Writing'] }
    rerender(<MessageItem m={message({ thread: thread({ answering: run }) })} onOpenThread={vi.fn()} />)
    expect(button(/Italian is working….*Writing/)).toBeTruthy()
    rerender(<MessageItem m={message({ thread: thread({ botAnswers: false }) })} onOpenThread={vi.fn()} />)
    expect(screen.queryByText(/repl(y|ies)$/)).toBeNull()
  })
})

describe('how it shows', () => {
  const mine = { author: 'me', noteId: 'Daily/2026-01-05', noteBody: 'Hello', noteHash: 'h' }

  it('my post that’s a note is its editor; not at the head of its thread, nor a job’s', () => {
    const { rerender } = show(mine, { primary: true })
    expect(screen.getByLabelText('Editor of Daily/2026-01-05').dataset.active).toBe('true')
    rerender(<MessageItem m={message(mine)} inThread />)
    expect(screen.queryByLabelText(/^Editor/)).toBeNull()
    expect(article().id).toBe('')
    rerender(<MessageItem m={message({ ...mine, author: 'italian' })} />)
    expect(screen.queryByLabelText(/^Editor/)).toBeNull()
    expect(article().id).toBe('m7')
  })

  it('another post written in takes the mic', () => {
    show(mine, { primary: true })
    fireEvent(window, new CustomEvent('nocha:post-editor', { detail: 'Daily/2026-01-04' }))
    expect(screen.getByLabelText(/^Editor/).dataset.active).toBe('false')
  })

  it('in a feed: led by its heading, and a long read one folds until Read more', () => {
    const tall = vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(900)
    show({ look: 'entry', html: ITEMS }, { fold: true })
    const text = article().textContent!
    expect(text.indexOf('Lesson')).toBeLessThan(text.indexOf('Italian · 07:30'))
    expect(text.match(/Lesson/g)).toHaveLength(1)
    fireEvent.click(button('Read more'))
    expect(screen.queryByRole('button', { name: 'Read more' })).toBeNull()
    tall.mockRestore()
  })

  it('a link’s card goes with its ✕, and comes back with Undo', async () => {
    show({ previews: [{ url: 'https://a.example', site: 'A', title: 'An article', description: null, image: null }] as unknown as Message['previews'] })
    fireEvent.click(button('Remove preview of An article'))
    expect(screen.queryByText('An article')).toBeNull()
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Preview removed', expect.anything()))
    pressToast()
    expect(await screen.findByText('An article')).toBeTruthy()
    expect(server.hidePreview).toHaveBeenLastCalledWith({ data: { messageId: 7, url: 'https://a.example', hidden: false } })
  })

  it('shows what the server says after a refresh', () => {
    const { rerender } = show()
    rerender(<MessageItem m={message({ todo: true, reactions: ['👀'], reminder: { dueAt: Date.now(), due: true } })} />)
    expect(button('Remove from To-do')).toBeTruthy()
    expect(button('Remove reaction 👀')).toBeTruthy()
    expect(button('Reminder')).toBeTruthy()
  })
})

it('posts close together by one author read as one; days split', () => {
  const at = (id: number, min: number, over: Partial<Message> = {}) => message({ id, createdAt: min * 60_000, ...over })
  expect(continues(at(1, 0), at(2, 4))).toBe(true)
  expect(continues(at(1, 0), at(2, 5))).toBe(false)
  expect(continues(at(1, 0), at(2, 1, { author: 'me' }))).toBe(false)
  expect(continues(undefined, at(1, 0))).toBe(false)
  expect(byDay([at(1, 0), at(2, 1), at(3, 2, { day: 'Tuesday' })]).map((d) => d.messages.length)).toEqual([2, 1])
})

describe('a day’s note in the Journal', () => {
  const mine = { look: 'day' as const, author: 'me', authorName: 'Sam', noteId: 'Daily/2026-01-05', noteBody: '- 09:00 up', noteHash: 'h' }

  it('is led by its day, with no name', () => {
    show({ ...mine, day: 'Today' })
    expect(screen.getByRole('heading', { name: 'Today' })).toBeTruthy()
    expect(screen.getByText('Monday 5 January')).toBeTruthy()
    expect(screen.queryByText('Sam')).toBeNull()
  })

  it('says an older day once', () => {
    show(mine)
    expect(screen.getAllByText('Monday 5 January')).toHaveLength(1)
  })
})

it('a standing note is led by its name, said once', () => {
  const note = { look: 'entry' as const, noteId: 'Jobs/Italian/Vocabulary', noteBody: 'ciao', noteHash: 'h' }
  const { unmount } = show({ ...note, html: '<p>ciao</p>' })
  expect(screen.getByRole('heading', { name: 'Vocabulary' })).toBeTruthy()
  unmount()
  const same = show({ ...note, html: '<h1>Vocabulary</h1><p>ciao</p>' })
  expect(screen.getAllByText('Vocabulary')).toHaveLength(1)
  same.unmount()
  show({ ...note, html: '<h2>Words</h2><p>ciao</p>' })
  expect(screen.getByText('Vocabulary')).toBeTruthy()
  expect(screen.getAllByText('Words')).toHaveLength(1)
})

it('where a post sits among the others', () => {
  const m = (id: number, look: Message['look']) => message({ id, look })
  expect(placeIn(undefined, m(1, 'day'))).toEqual({ title: 'Monday 5 January', rule: false, compact: false })
  expect(placeIn(m(1, 'chat'), m(2, 'day')).title).toBeUndefined()
  expect(placeIn(m(1, 'entry'), m(2, 'entry')).rule).toBe(true)
  expect(placeIn(m(1, 'entry'), m(2, 'entry'), true).rule).toBe(false)
  expect(placeIn(m(1, 'chat'), m(2, 'chat')).compact).toBe(true)
  expect(placeIn(m(1, 'chat'), m(2, 'chat'), true).compact).toBe(false)
  // Neither of these has a name over it that the message under it could share.
  expect(placeIn(m(1, 'day'), m(2, 'chat')).compact).toBe(false)
  expect(placeIn(m(1, 'entry'), m(2, 'chat')).compact).toBe(false)
})
