// @vitest-environment happy-dom
// Everything in the rail down the left (components/NavRail.tsx) has Nocha's menu on a right-click, as the side panel's rows do.
import { enqueue, root, router } from './ui'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'

const loaded = (o?: { select?: (d: unknown) => unknown }) => (o?.select ? o.select(root) : root)
vi.doMock('@tanstack/react-router', () => ({
  useRouter: () => router,
  useNavigate: () => router.navigate,
  useLoaderData: loaded,
  useMatch: () => undefined,
  useLocation: () => '/',
  useRouterState: () => '/',
  getRouteApi: () => ({ useLoaderData: loaded }),
  Link: ({ to, params: _p, search: _s, activeProps: _a, preload: _l, ...rest }: { to: string; [k: string]: unknown }) => <a href={to} {...rest} />,
}))
vi.doMock('#/lib/page-transition', () => ({ isTabPage: () => true, tabPath: (p: string) => p, useShownPathname: () => '/', tabLink: (to: string) => ({ to }) }))
vi.doMock('#/components/capture/use-capture-queue', () => ({ useCaptureQueue: () => ({ pending: 0, sending: false, setSending: () => {}, keep: () => {} }) }))
const { Rail, TabBar } = await import('#/components/NavRail')

const rail = () => render(<Rail pathname="/" counts={{ unread: 3, todo: 1, later: 0 }} order={['/', '/channels/journal', '/projects', '/agents', '/calendar', '/todo', '/later', '/search']} />)
const itemsOf = (el: Element) => {
  const ours = !fireEvent.contextMenu(el, { clientX: 5, clientY: 5 })
  const names = [...document.querySelectorAll('[role="menuitem"]')].map((i) => i.textContent)
  const open = document.querySelector('[role="menu"]')
  if (open) fireEvent.keyDown(open, { key: 'Escape' })
  return ours ? names : []
}

beforeEach(() => void Object.assign(root, { settings: { name: 'Me', emoji: '🙂', palette: 'x' }, signedIn: true }))

it('every one of them opens a menu with something in it', () => {
  const { container } = rail()
  const all = [...container.querySelectorAll('nav a, nav button')]
  expect(all).toHaveLength(10) // eight places, the +, you
  expect(all.filter((el) => itemsOf(el).length === 0).map((el) => el.getAttribute('aria-label'))).toEqual([])
  expect(itemsOf(screen.getByRole('button', { name: /^Write/ }))).toEqual(['Write', 'Speak'])
})

it('Home marks read all that it counts', async () => {
  rail()
  fireEvent.contextMenu(screen.getByRole('link', { name: 'Home, 3' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Mark all read' }))
  await waitFor(() => expect(enqueue).toHaveBeenLastCalledWith({ kind: 'all-read', notes: false, home: true, undoKey: expect.any(String) }))
})

it.each([Rail, TabBar])('every place in %s has Reorder tabs, to where they are sorted', async (Navigation) => {
  render(<Navigation pathname="/" counts={{ unread: 0, todo: 0, later: 0 }} order={['/', '/calendar', '/search']} />)
  for (const name of ['Home', 'Calendar', 'Search']) expect(itemsOf(screen.getByRole('link', { name }))).toContain('Reorder tabs')
  fireEvent.contextMenu(screen.getByRole('link', { name: 'Calendar' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Reorder tabs' }))
  await waitFor(() => expect(router.navigate).toHaveBeenLastCalledWith({ to: '/settings/{-$section}', params: { section: 'appearance' }, hash: 'tab-bar' }))
})

it('a tap on Search focuses a text box at once, so iOS raises the keyboard', () => {
  render(<TabBar pathname="/" counts={{ unread: 0, todo: 0, later: 0 }} order={['/', '/search']} />)
  fireEvent.click(screen.getByRole('link', { name: 'Home' }))
  expect(document.activeElement?.tagName).not.toBe('INPUT')
  fireEvent.click(screen.getByRole('link', { name: 'Search' }))
  expect(document.activeElement?.tagName).toBe('INPUT')
})

it.each([Rail, TabBar])('shows the day and short month in %s and refreshes both on wake', (Navigation) => {
  vi.useFakeTimers()
  try {
    vi.setSystemTime(new Date(2026, 11, 31))
    render(<Navigation pathname="/" counts={{ unread: 0, todo: 0, later: 0 }} order={['/calendar']} />)
    const calendar = screen.getByRole('link', { name: 'Calendar' })
    expect(calendar.textContent).toBe('31Dec')
    vi.setSystemTime(new Date(2027, 0, 1))
    fireEvent(document, new Event('visibilitychange'))
    expect(calendar.textContent).toBe('1Jan')
  } finally {
    vi.useRealTimers()
  }
})

it.each([
  ['/channels/journal', 'Journal'],
  ['/channels/journal/12', 'Journal'],
  ['/projects/cinema', 'Projects'],
  ['/channels/italian', 'Home'],
  ['/todo', 'Home'], // taken out of the bar
  ['/help', undefined],
])('at %s, %s is lit', (pathname, name) => {
  const { container } = render(<Rail pathname={pathname} counts={{ unread: 0, todo: 0, later: 0 }} order={['/', '/channels/journal', '/projects', '/search']} />)
  expect([...container.querySelectorAll('[aria-current=page]')].map((a) => a.getAttribute('aria-label'))).toEqual(name ? [name] : [])
})
