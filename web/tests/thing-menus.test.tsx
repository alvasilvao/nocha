// @vitest-environment happy-dom
// The menus of things that aren't the panel's rows: a to-do's (components/todo-menu.tsx), one on the calendar
// (CalendarMenu.tsx), a link or #tag in a note's text (NoteLinkMenu.tsx), a job's and an agent's.
import { enqueue, longPress, pressToast, root, router, server, toast } from './ui'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import type { CalItem } from '#/functions/calendar'
import { parseTodo } from '#/lib/todo-fields'

const loaded = (o?: { select?: (d: unknown) => unknown }) => (o?.select ? o.select(root) : root)
vi.doMock('@tanstack/react-router', () => ({
  useRouter: () => router,
  useNavigate: () => router.navigate,
  useLoaderData: loaded,
  useRouterState: () => false,
  useMatch: () => undefined,
  getRouteApi: () => ({ useLoaderData: loaded }),
  Link: ({ ref, children }: { ref?: React.Ref<HTMLAnchorElement>; children: React.ReactNode }) => <a ref={ref} href="/x">{children}</a>,
}))
const { CalendarMenu } = await import('#/components/calendar/CalendarMenu')
const { DayList, ItemChip } = await import('#/components/calendar/items')
const { NoteLinkMenu } = await import('#/components/NoteLinkMenu')
const { AgentSection } = await import('#/components/agents/AgentSection')
const { dayChoices } = await import('#/components/todo-menu')

beforeEach(() => {
  Object.assign(root, {
    notesTree: { folders: ['Trips'], notes: [{ id: 'Trips/Boat', title: 'Boat', folder: 'Trips' }], channels: [], posts: {}, tags: [], version: 1 },
    stars: [], sections: [], noteReminders: {},
  })
})
const names = async () => (await screen.findAllByRole('menuitem')).map((i) => i.querySelector('span')?.textContent)
const rightClick = (el: Element) => fireEvent.contextMenu(el, { clientX: 5, clientY: 5 })

const raw = '- [ ] call Ana 📅 2020-01-06 14:00-15:00 🔔 1h'
const todo: CalItem = { id: 't:A:3', day: '2020-01-06', kind: 'todo', time: null, title: 'call Ana', html: 'call Ana', href: '/notes/a', ref: { noteId: 'A', line: 3, raw }, fields: parseTodo(raw.slice(6)) }

it('next week is its Monday, and left out when that is tomorrow', () => {
  expect(dayChoices(new Date(2026, 11, 26)).map((c) => c.day)).toEqual(['2026-12-26', '2026-12-27', '2026-12-28'])
  expect(dayChoices(new Date(2026, 11, 27)).map((c) => c.day)).toEqual(['2026-12-27', '2026-12-28'])
  expect(dayChoices(new Date(2026, 11, 28)).map((c) => c.day)).toEqual(['2026-12-28', '2026-12-29', '2027-01-04'])
})

it('a to-do moved keeps its time and notification, and Undo puts its day back', async () => {
  server.editTodo.mockResolvedValue({ raw: 'NEW' })
  render(<CalendarMenu items={[todo]} onOpen={() => {}}><DayList items={[todo]} isToday={false} /></CalendarMenu>)
  rightClick(screen.getByText('call Ana'))
  expect((await names()).slice(0, 3)).toEqual(['Open', 'Mark as done', 'Today'])
  fireEvent.click(screen.getByRole('menuitem', { name: /Tomorrow/ }))
  const same = { noteId: 'A', line: 3, text: 'call Ana', start: 840, end: 900, remind: 60 }
  await waitFor(() => expect(server.editTodo).toHaveBeenCalledExactlyOnceWith({ data: expect.objectContaining({ ...same, raw, day: dayChoices()[1].day }) }))
  await waitFor(() => expect(toast).toHaveBeenCalled())
  await act(async () => void (await pressToast()))
  expect(server.editTodo).toHaveBeenLastCalledWith({ data: expect.objectContaining({ ...same, raw: 'NEW', day: '2020-01-06' }) })
})

it('a to-do’s status is set from its menu, and Undo puts back the one it had', async () => {
  server.editTodo.mockResolvedValue({ raw: 'NEW' })
  const doing = { ...todo, ref: { ...todo.ref!, raw: raw.replace('[ ]', '[/]') } }
  render(<CalendarMenu items={[doing]} onOpen={() => {}}><DayList items={[doing]} isToday={false} /></CalendarMenu>)
  rightClick(screen.getByText('call Ana'))
  // Not the one it has.
  const shown = await names()
  expect(shown).toEqual(expect.arrayContaining(['To do', 'Cancelled']))
  expect(shown).not.toContain('In progress')
  fireEvent.click(screen.getByRole('menuitem', { name: 'Cancelled' }))
  await waitFor(() => expect(toast).toHaveBeenCalledWith('Cancelled', expect.anything()))
  expect(server.editTodo).toHaveBeenLastCalledWith({ data: expect.objectContaining({ raw: doing.ref.raw, day: '2020-01-06', start: 840, remind: 60, status: 'cancelled' }) })
  await act(async () => void (await pressToast()))
  expect(server.editTodo).toHaveBeenLastCalledWith({ data: expect.objectContaining({ raw: 'NEW', status: 'doing' }) })
})

it('a to-do deleted can be put back where it was', async () => {
  server.deleteTodo.mockResolvedValue({ line: 7 })
  render(<CalendarMenu items={[todo]} onOpen={() => {}}><DayList items={[todo]} isToday={false} /></CalendarMenu>)
  rightClick(screen.getByText('call Ana'))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }))
  await waitFor(() => expect(toast).toHaveBeenCalled())
  await act(async () => void (await pressToast()))
  expect(server.undoDeleteTodo).toHaveBeenCalledExactlyOnceWith({ data: { noteId: 'A', line: 7, raw } })
})

it('on the calendar a held finger opens the menu in a list, not on the hours; a mouse, on both', async () => {
  vi.useFakeTimers()
  try {
    const { container } = render(<CalendarMenu items={[todo]} onOpen={() => {}}><ItemChip item={todo} /></CalendarMenu>)
    const chip = container.querySelector('[data-open]')!
    longPress(chip)
    act(() => vi.advanceTimersByTime(600))
    // The phone's own contextmenu after it isn't a right-click.
    rightClick(chip)
    expect(document.querySelector('[role="dialog"], [role="menu"]')).toBeNull()
    act(() => vi.advanceTimersByTime(2000))
    rightClick(chip)
    expect(document.querySelector('[role="menu"]')).toBeTruthy()
  } finally {
    vi.useRealTimers()
  }
})

it('held in a day’s list: the sheet, with its editor', async () => {
  render(<CalendarMenu items={[todo]} onOpen={() => {}}><DayList items={[todo]} isToday={false} /></CalendarMenu>)
  longPress(screen.getByText('call Ana'))
  fireEvent.click(await screen.findByRole('button', { name: 'Edit…' }))
  expect(await screen.findByDisplayValue('call Ana')).toBeTruthy()
})

it('a post on the calendar can be a to-do or a reminder; a run can start now', async () => {
  const post: CalItem = { id: 'p:12', day: '2020-01-06', kind: 'post', time: 5, title: 'Results', sub: '#football', href: '/messages/12' }
  const job: CalItem = { id: 'j:football:9', day: '2020-01-06', kind: 'job', time: 9, title: 'Football run', href: '/channels/football' }
  server.runJobNow.mockResolvedValue({ label: 'Football' })
  render(<CalendarMenu items={[post, job]} onOpen={() => {}}><DayList items={[post, job]} isToday={false} /></CalendarMenu>)
  rightClick(screen.getByText('Results'))
  expect(await names()).toEqual(['Open', 'Open in #football', 'Add to To-do', 'Remind me', 'Open in new tab', 'Copy link'])
  fireEvent.click(screen.getByRole('menuitem', { name: 'Add to To-do' }))
  await waitFor(() => expect(server.setMessageTodo).toHaveBeenCalledWith({ data: { messageId: 12, item: null, on: true } }))
  rightClick(screen.getByText('Football run'))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Run now' }))
  await waitFor(() => expect(server.runJobNow).toHaveBeenCalledWith({ data: 'football' }))
})

it('in a note’s text only links and tags have a menu; the rest keeps the browser’s', async () => {
  const s = { openLink: vi.fn(), flush: vi.fn(async () => {}), editor: { current: null } }
  render(
    <NoteLinkMenu s={s}>
      <div contentEditable suppressContentEditableWarning>
        plain <span className="cm-wikilink" data-target="Boat|my boat">my boat</span> <span className="cm-wikilink" data-target="Nope">Nope</span>{' '}
        <span className="cm-wikilink" data-target="#Here">Here</span> <span className="cm-tag" data-tag="sea">#sea</span> <b>words</b>
      </div>
    </NoteLinkMenu>,
  )
  for (const t of ['words', 'Here']) expect(rightClick(screen.getByText(t))).toBe(true)
  expect(document.querySelector('[role="menu"]')).toBeNull()

  expect(rightClick(screen.getByText('my boat'))).toBe(false)
  expect(await names()).toContain('Rename…')
  expect(screen.getByRole('menu').textContent).toContain('Trips/Boat')
  expect(s.flush).toHaveBeenCalledOnce()
  fireEvent.click(screen.getByRole('menuitem', { name: /^Open( beside)?$/ }))
  expect(s.openLink).toHaveBeenCalledWith('Boat|my boat', expect.anything())

  rightClick(screen.getByText('Nope'))
  expect(await names()).toEqual(['Create the note', 'Copy [[link]]'])
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
  rightClick(screen.getByText('#sea'))
  expect(await names()).toEqual(['Open the tag', 'Search for it', 'Copy tag'])
})

it('a file in a note has its menu: taken out with Undo, but not from a quote; a file’s [[link]] too', async () => {
  const putBack = vi.fn()
  const removeCard = vi.fn(() => putBack)
  const s = { openLink: vi.fn(), flush: vi.fn(async () => {}), editor: { current: { removeCard } as never } }
  const link = '<a class="file-link" href="/api/file/Attachments/My%20plan.pdf">📎 plan</a>'
  server.getEmbeds.mockResolvedValue({ 'My plan.pdf': `<p>${link}</p>`, 'v0.2': '<p><span class="file-missing">v0.2</span></p>' })
  render(
    <NoteLinkMenu s={s}>
      <div className="cm-embed"><a className="file-image" href="/api/file/Attachments/boat.png">boat</a></div>
      <div className="cm-embed"><div className="embed"><a className="file-link" href="/api/file/Attachments/quoted.pdf">quoted</a></div></div>
      <span className="cm-wikilink" data-target="My plan.pdf">plan</span> <span className="cm-wikilink" data-target="v0.2">v0.2</span>
    </NoteLinkMenu>,
  )
  const close = () => fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
  expect(rightClick(screen.getByText('boat'))).toBe(false)
  expect(await names()).toEqual(expect.arrayContaining(['Attachments', 'Download', 'Copy ![[link]]']))
  fireEvent.click(screen.getByRole('menuitem', { name: /Remove from the note/ }))
  expect(removeCard).toHaveBeenCalledExactlyOnceWith(screen.getByText('boat'))
  await pressToast()
  expect(putBack).toHaveBeenCalledOnce()

  rightClick(screen.getByText('quoted'))
  expect(await names()).not.toContain('Remove from the note')
  close()
  rightClick(screen.getByText('plan'))
  await waitFor(async () => expect(await names()).toContain('Download'))
  expect(await names()).not.toContain('Create the note')
  close()
  rightClick(screen.getByText('v0.2'))
  await waitFor(async () => expect(await names()).toContain('Create the note'))
})

it('an agent and its job have their menus, and Edit opens the job’s form', async () => {
  const job = { name: 'football', label: 'Football', icon: '⚽', paused: false, schedule: [], next: null, last: null, result: 'success', post: { kind: 'channel' }, access: [], reach: { web: true, connectors: [] }, instructions: '', ownPrompt: false }
  const agent = { id: 'scout', label: 'Scout', icon: '🔭', about: '', default: false, soul: '', limits: null, limitsAccess: [], reach: { web: false, connectors: [] }, jobs: [job] }
  server.getTimerDetail.mockResolvedValue({ prompt: [], log: '' })
  const toggle = vi.fn()
  render(<AgentSection a={agent as never} agents={[agent as never]} now={0} open onToggle={toggle} />)
  fireEvent.click(screen.getByRole('button', { name: 'Scout' }))
  expect(toggle).toHaveBeenCalledOnce()
  rightClick(screen.getByText('Scout'))
  expect(await names()).toEqual(['DM', 'New job', 'Ideas and templates', 'Edit…', 'Delete'])
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
  rightClick(screen.getByText(/⚽ Football/))
  expect(await names()).toEqual(['Run now', 'Pause', 'Open its channel', 'Change times…', 'Edit…', 'Delete'])
  fireEvent.click(screen.getByRole('menuitem', { name: 'Edit…' }))
  expect(await screen.findByDisplayValue('Football')).toBeTruthy()
})

it('letting go of the right button, or lifting the finger, picks nothing in the menu it opened', async () => {
  const onOpen = vi.fn()
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { vibrate: () => true }))
  try {
    render(<CalendarMenu items={[todo]} onOpen={onOpen}><DayList items={[todo]} isToday={false} /></CalendarMenu>)
    const row = screen.getByText('call Ana')
    rightClick(row)
    const first = await screen.findByRole('menuitem', { name: 'Open' })
    fireEvent.pointerUp(first, { button: 2 })
    expect(onOpen).not.toHaveBeenCalled()
    fireEvent.pointerUp(first, { button: 0 })
    expect(onOpen).toHaveBeenCalledOnce()

    longPress(row)
    await screen.findByRole('button', { name: 'Open' })
    // Not prevented, the browser would tap what's under the finger now.
    expect(fireEvent.touchEnd(row)).toBe(false)
    expect(fireEvent.touchEnd(row)).toBe(true)
  } finally {
    vi.unstubAllGlobals()
  }
})

it('a ~channel and a ~folder in a note’s text have theirs, with where they are', async () => {
  Object.assign(root, { channels: [{ id: 'sea', name: 'sea', dm: null }] })
  const s = { openLink: vi.fn(), flush: vi.fn(async () => {}), editor: { current: null } }
  render(
    <NoteLinkMenu s={s}>
      <span className="cm-place" data-place="sea">~sea</span> <span className="cm-place" data-place="trips">~trips</span>
    </NoteLinkMenu>,
  )
  rightClick(screen.getByText('~sea'))
  expect(await names()).toEqual(['Open the channel', 'Copy ~link'])
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
  rightClick(screen.getByText('~trips'))
  expect((await names()).slice(0, 2)).toEqual(['Open the folder', 'Copy ~link'])
  expect(screen.getByRole('menu').textContent).toContain('Trips')
  expect(await names()).toContain('Rename or move…')
})

it('a web link in a note’s text has its menu, a mail one and one to a page of Nocha too; a javascript: one doesn’t', async () => {
  const s = { openLink: vi.fn(), flush: vi.fn(async () => {}), editor: { current: null } }
  const open = vi.spyOn(window, 'open').mockReturnValue(null)
  const link = (href: string, name: string) => <span className="cm-mdlink" data-href={href}>{name}</span>
  render(
    <NoteLinkMenu s={s}>
      {link('https://www.example.com/boats?x=1', 'boats')} {link('mailto:ana@example.com?subject=Hi', 'Ana')} {link('/messages/12', 'post')} {link('javascript:alert(1)', 'bad')}
    </NoteLinkMenu>,
  )
  const close = () => fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
  expect(rightClick(screen.getByText('bad'))).toBe(true)
  expect(document.querySelector('[role="menu"]')).toBeNull()

  expect(rightClick(screen.getByText('boats'))).toBe(false)
  expect(await names()).toEqual(['Open link', 'Save to Read later', 'Copy link address'])
  fireEvent.click(screen.getByRole('menuitem', { name: 'Open link' }))
  expect(open).toHaveBeenCalledExactlyOnceWith('https://www.example.com/boats?x=1', '_blank', 'noopener,noreferrer')
  rightClick(screen.getByText('boats'))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Save to Read later' }))
  await waitFor(() => expect(toast).toHaveBeenCalledWith('Saved to Read later', expect.anything()))
  expect(enqueue).toHaveBeenCalledExactlyOnceWith({ kind: 'later-add', url: 'https://www.example.com/boats?x=1' })

  rightClick(screen.getByText('Ana'))
  expect(await names()).toEqual(['Write an email', 'Copy email address'])
  close()
  rightClick(screen.getByText('post'))
  expect(await names()).toEqual(['Open link', 'Copy link address'])
  open.mockRestore()
})
