// A page loaded before stays when loading it again gets no answer (lib/keep-loaded.ts).
import { createMemoryHistory, createRootRoute, createRoute, createRouter } from '@tanstack/react-router'
import { expect, it, vi } from 'vitest'
import { keepLoaded } from '#/lib/keep-loaded'

const away = () => Promise.reject(new Error('NOCHA_UNAVAILABLE:offline'))

async function app() {
  const load = vi.fn(async (id: string): Promise<string> => `note ${id}`)
  const root = createRootRoute()
  const home = createRoute({ getParentRoute: () => root, path: '/' })
  const note = createRoute({ getParentRoute: () => root, path: '/n/$id', loader: ({ params }) => load(params.id) })
  const router = createRouter({ routeTree: root.addChildren([home, note]), history: createMemoryHistory({ initialEntries: ['/n/a'] }) })
  keepLoaded(router)
  await router.load()
  const shown = () => {
    const m = router.state.matches.at(-1)!
    return { status: m.status, data: m.loaderData }
  }
  // Nothing is mounted here to load the page an address change leads to.
  const go = async (href: string) => {
    router.history.push(href)
    await router.load({ sync: true })
  }
  return { router, load, shown, go }
}

it('keeps the page on screen when a reload gets no answer, and updates it once one does', async () => {
  const { router, load, shown } = await app()
  load.mockImplementation(away)
  await router.invalidate({ sync: true })
  expect(shown()).toEqual({ status: 'success', data: 'note a' })
  load.mockResolvedValue('newer')
  await router.invalidate({ sync: true })
  expect(shown()).toEqual({ status: 'success', data: 'newer' })
})

it('keeps a page left and come back to, but not one never opened', async () => {
  const { router, load, shown, go } = await app()
  await go('/')
  expect(shown().data).toBeUndefined()
  load.mockImplementation(away)
  await go('/n/a')
  await router.invalidate({ sync: true })
  expect(shown()).toEqual({ status: 'success', data: 'note a' })
  await go('/n/b')
  expect(shown().status).toBe('error')
})

it('still shows any other failure', async () => {
  const { router, load, shown } = await app()
  load.mockRejectedValue(new Error('a bug'))
  await router.invalidate({ sync: true })
  expect(shown().status).toBe('error')
})
