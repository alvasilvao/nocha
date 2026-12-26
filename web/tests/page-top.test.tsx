// @vitest-environment happy-dom
// A page opens at its top, however far down the one before was left (lib/page-top.ts), on a computer.
import { Outlet, RouterProvider, createBrowserHistory, createRootRoute, createRoute, createRouter } from '@tanstack/react-router'
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { openAtTop, scrollToTop } from '#/lib/page-top'
import { isNarrow, isWide } from '#/lib/viewport'

const settle = (ms = 60) => act(() => new Promise<void>((r) => setTimeout(r, ms)))
const pane = () => document.getElementById('pane')!

/** Threads on screen, 400 px down, come to from Read later (which takes a moment to load again). */
async function threads() {
  window.history.replaceState(null, '', '/later')
  const root = createRootRoute({
    component: () => (
      <div id="pane" data-scroll-restoration-id="pane">
        <Outlet />
      </div>
    ),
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
