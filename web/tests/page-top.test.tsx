// @vitest-environment happy-dom
// A page opens at its top, however far down the one before was left (lib/page-top.ts), on a computer.
import { Outlet, RouterProvider, createBrowserHistory, createRootRoute, createRoute, createRouter } from '@tanstack/react-router'
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { channelLanded, homeToTop, landsItself, openAtTop, paneKey, scrollToTop, usePaneKey } from '#/lib/page-top'
import { isNarrow, isWide } from '#/lib/viewport'

const settle = (ms = 60) => act(() => new Promise<void>((r) => setTimeout(r, ms)))
const pane = () => document.getElementById('pane')!

/** Threads on screen, 400 px down, come to from Read later (which takes a moment to load again). */
async function threads() {
  window.history.replaceState(null, '', '/later')
  const root = createRootRoute({
    component: function Layout() {
      return (
        <div key={usePaneKey()} id="pane" data-scroll-restoration-id="pane">
          <Outlet />
        </div>
      )
    },
  })
  const page = (path: string, ms = 0) =>
    createRoute({ getParentRoute: () => root, path, gcTime: 0, loader: () => new Promise((r) => setTimeout(r, ms)), component: () => <p id="there">{path}</p> })
  const router = createRouter({
    routeTree: root.addChildren([page('/later', 40), page('/threads/{-$thread}'), page('/todo'), page('/notes/$')]),
    history: createBrowserHistory(),
    scrollRestoration: true,
    scrollToTopSelectors: scrollToTop,
  })
  openAtTop(router)
  render(<RouterProvider router={router as never} />)
  await settle(100)
  const go = async (href: string) => {
    act(() => router.history.push(href))
    await settle()
  }
  await go('/threads')
  scrollTo(400)
  return { router, go }
}

function scrollTo(y: number) {
  pane().scrollTop = y
  pane().dispatchEvent(new Event('scroll'))
}

beforeEach(() => {
  expect([isWide(), isNarrow()]).toEqual([true, false])
})
afterEach(cleanup)

it('opens another page at its top, and Back at its place', async () => {
  const { router, go } = await threads()
  await go('/todo')
  expect(pane().scrollTop).toBe(0)
  act(() => router.history.back())
  await settle()
  expect(pane().scrollTop).toBe(400)
})

it('does so for a link followed before Back has loaded', async () => {
  const { router } = await threads()
  act(() => router.history.back())
  await settle(15)
  expect(router.state.resolvedLocation?.pathname).toBe('/threads')
  act(() => router.history.push('/todo'))
  await settle(100)
  expect(router.state.resolvedLocation?.pathname).toBe('/todo')
  expect(pane().scrollTop).toBe(0)
})

it('does so when the #anchor is not on the page, where Back still keeps its place', async () => {
  const { router, go } = await threads()
  await go('/todo#gone')
  expect(pane().scrollTop).toBe(0)
  scrollTo(200)
  await go('/later')
  act(() => router.history.back())
  await settle()
  expect(pane().scrollTop).toBe(200)
})

it('does so when a page takes the place of another in history', async () => {
  const { router } = await threads()
  act(() => router.history.replace('/todo'))
  await settle()
  expect(pane().scrollTop).toBe(0)
})

it('stays where it is for a thread opened beside the list, a reload and a renamed note', async () => {
  const { router, go } = await threads()
  await go('/threads/8')
  expect(pane().scrollTop).toBe(400)
  await go('/notes/old')
  expect(pane().scrollTop).toBe(0)
  scrollTo(300)
  await act(() => router.invalidate())
  expect(pane().scrollTop).toBe(300)
  act(() => router.history.replace('/notes/new'))
  await settle()
  expect(pane().scrollTop).toBe(300)
})

// A scroll still coasting goes on in the element it began in, whatever its scrollTop is set to.
it('gives another page a pane of its own, so a coasting scroll stays behind', async () => {
  const { router, go } = await threads()
  const list = pane()
  await go('/threads/8')
  await act(() => router.invalidate())
  expect(pane()).toBe(list)
  await go('/todo')
  expect(pane()).not.toBe(list)
  expect(list.isConnected).toBe(false)
  await go('/notes/first')
  const first = pane()
  act(() => router.history.replace('/notes/first-renamed'))
  await settle()
  expect(pane()).toBe(first)
  await go('/notes/second')
  expect(pane()).not.toBe(first)
})

it('keeps a channel its pane with a thread open, on any screen', () => {
  const key = (path: string) => paneKey(path, 'channels')
  expect(key('/channels/news/8')).toBe(key('/channels/news'))
  expect(key('/channels/news')).not.toBe(key('/channels/work'))
})

// Safari gives a hidden box its old place back as it shows again, so Home has to be at its top before that. Only
// a box on screen can be scrolled: this one, like a real one, takes no scroll while hidden.
it("puts a phone's Home at its top as it's hidden; a computer's panel stays put", () => {
  const home = document.createElement('aside')
  let y = 720
  Object.defineProperty(home, 'scrollTop', { get: () => y, set: (v: number) => home.style.display === 'block' && (y = v) })
  homeToTop(home)
  expect(y).toBe(720)
  const narrow = vi.spyOn(window, 'matchMedia').mockImplementation((q) => ({ matches: /max-width|width </.test(q) }) as MediaQueryList)
  expect(isNarrow()).toBe(true)
  homeToTop(home)
  narrow.mockRestore()
  expect(y).toBe(0)
  expect(home.style.display).toBe('')
})

it('gives each folder, tag and Settings section a pane of its own, and the calendar one for all its days', () => {
  for (const [a, b] of [['/folders/work', '/folders/home'], ['/tags/sport', '/tags/sport/cycling'], ['/settings/appearance', '/settings/voice']])
    expect(paneKey(a, 'same')).not.toBe(paneKey(b, 'same'))
  expect(paneKey('/calendar/week/2026-12-24', 'cal')).toBe(paneKey('/calendar', 'cal'))
})

it('a channel the server sent isn’t put back at its top as the app starts, until it has landed', async () => {
  vi.resetModules()
  const fresh = await import('#/lib/page-top')
  expect(fresh.landsItself('/channels/journal')).toBe(true)
  // The router tells of the first page more than once.
  expect(fresh.landsItself('/channels/journal')).toBe(true)
  for (const other of ['/channels/journal/12', '/notes/boat', '/']) expect(fresh.landsItself(other)).toBe(false)
  fresh.channelLanded()
  expect(fresh.landsItself('/channels/journal')).toBe(false)
  channelLanded()
  expect(landsItself('/channels/journal')).toBe(false)
})
