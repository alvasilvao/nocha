// @vitest-environment happy-dom
// A channel's menu (components/ChannelList.tsx): the agents and jobs that work in it, each a way to its place on the Agents page.
import { longPress, root, router, server } from './ui'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { NochaSection } from '#/components/PanelSections'
import type { ChannelSummary } from '#/functions/channels'

vi.doMock('#/components/NavRail', () => ({ BandIcons: () => null }))
vi.doMock('#/components/NochaMenu', () => ({ NochaMenu: () => null, SECTION_ICONS: {} }))
vi.doMock('#/components/PanelSections', () => ({ PanelSections: ({ nochas }: { nochas: NochaSection[] }) => nochas.map((s) => <div key={s.id}>{s.show({ actions: [] })}</div>), NewSectionRow: () => null, useNewSection: () => async () => {}, newSectionAction: () => ({ label: 'New section…', onSelect: () => {} }) }))
vi.doMock('#/components/PanelNotes', () => ({ PanelNotes: () => null }))
vi.doMock('#/components/SetupList', () => ({ SetupList: () => null }))
vi.doMock('#/lib/unsent-notes', () => ({ useStuckDrafts: () => [] }))
vi.doMock('#/lib/outbox', () => ({ enqueue: vi.fn(), unreadNow: (_id: string, n: number) => n, newNotesNow: (n: number) => n, answersNow: (_id: string, n: number) => n, remindersNow: (n: number) => n, useOutbox: () => [] }))
vi.doMock('@tanstack/react-router', async () => ({
  useRouter: () => router,
  useMatch: () => undefined,
  useLocation: () => undefined,
  useLoaderData: (o?: { select?: (d: unknown) => unknown }) => (o?.select ? o.select(root) : root),
  getRouteApi: () => ({ useLoaderData: (o?: { select?: (d: unknown) => unknown }) => (o?.select ? o.select(root) : root) }),
  Link: ({ ref, children }: { ref?: React.Ref<HTMLAnchorElement>; children: React.ReactNode }) => <a ref={ref} href="/x">{children}</a>,
}))
const { ChannelList } = await import('#/components/ChannelList')

const channel = (id: string): ChannelSummary => ({
  id, name: id, icon: '#', hue: 0, unread: 0, lastAt: 1, lastWhen: '', lastPreview: '', starred: false, muted: false, push: true, dm: null,
})
const list = () =>
  render(<ChannelList section="home" channels={[channel('football'), channel('trips')]} stars={[]} sections={[]} notesTree={{} as never} threads={{ unread: 0, any: false }} drafts={0} />)
const works = { football: { agents: [{ id: 'scout', label: 'Football', icon: '🔭' }], jobs: [{ name: 'football', label: 'Football', icon: '⚽' }] } }

it('held: its agent and its job, by the same name, each go to their own place', async () => {
  server.getChannelWorkers.mockResolvedValue(works)
  list()
  longPress(screen.getByText('football'))
  fireEvent.click(await screen.findByRole('button', { name: /Football.*Job/ }))
  await waitFor(() => expect(router.navigate).toHaveBeenCalledExactlyOnceWith({ to: '/agents', hash: 'job-football' }))
  longPress(screen.getByText('football'))
  fireEvent.click(await screen.findByRole('button', { name: /Football.*Agent/ }))
  await waitFor(() => expect(router.navigate).toHaveBeenLastCalledWith({ to: '/agents', hash: 'agent-scout' }))
})

it('right-clicked: the same; a channel nobody works in has no such part', async () => {
  server.getChannelWorkers.mockResolvedValue(works)
  list()
  fireEvent.contextMenu(screen.getByText('trips'))
  expect(await screen.findByRole('menuitem', { name: /Mute/ })).toBeTruthy()
  expect(screen.queryByText('Agents and jobs')).toBeNull()
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
  fireEvent.contextMenu(screen.getByText('football'))
  expect(await screen.findByText('Agents and jobs')).toBeTruthy()
  expect(screen.getByRole('menuitem', { name: /Football.*Job/ })).toBeTruthy()
})

it('Getting started has its removal there, and no other channel does', async () => {
  server.getChannelWorkers.mockResolvedValue({})
  server.deleteFolder.mockResolvedValue({ ok: true, undo: 'x' })
  const started = { ...channel('getting-started'), gettingStarted: 'Getting started' }
  render(<ChannelList section="home" channels={[started, channel('trips')]} stars={[]} sections={[]} notesTree={{} as never} threads={{ unread: 0, any: false }} drafts={0} />)
  fireEvent.contextMenu(screen.getByText('trips'))
  await screen.findByRole('menuitem', { name: /Mute/ })
  expect(screen.queryByText('Remove Getting started')).toBeNull()
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
  fireEvent.contextMenu(screen.getByText('getting-started'))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Remove Getting started' }))
  await waitFor(() => expect(server.deleteFolder).toHaveBeenCalledExactlyOnceWith({ data: 'Getting started' }))
})

it('DM agents has every DM, also one starred or in a section of mine', async () => {
  server.getChannelWorkers.mockResolvedValue({})
  const dm = (id: string, label: string, starred = false) => ({ ...channel(id), starred, dm: { label, icon: '🤖' } }) as ChannelSummary
  const ref = (r: string) => ({ kind: 'channel' as const, ref: r })
  render(
    <ChannelList section="home" channels={[channel('football'), channel('trips'), dm('dm-ana', 'Ana', true), dm('dm-zoe', 'Zoe')]} stars={[ref('dm-ana')]}
      sections={[{ id: 1, name: 'Mine', items: [ref('dm-ana'), ref('dm-zoe'), ref('trips')] }]} notesTree={{} as never} threads={{ unread: 0, any: false }} drafts={0} />,
  )
  // The phone's row and DM agents; and Ana in Starred. (My sections are left out here.)
  expect(screen.getAllByText('Zoe')).toHaveLength(2)
  expect(screen.getAllByText('Ana')).toHaveLength(3)
  expect(screen.queryByText('trips')).toBeNull()
})
