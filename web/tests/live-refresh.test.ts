// When an open page reloads after a live update (lib/live-refresh.ts).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { HIDDEN_MS, liveRefresh, notAgents, trackReloads } from '#/lib/live-refresh'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

const page = () => {
  const p = { hidden: false, reloaded: -1, all: vi.fn(), sidebar: vi.fn() }
  return { p, live: liveRefresh({ all: p.all, sidebar: p.sidebar, hidden: () => p.hidden, reloadedAt: () => p.reloaded }) }
}

it('in view: everything, once for changes close together', () => {
  const { p, live } = page()
  live.changed()
  live.changed()
  vi.advanceTimersByTime(300)
  expect(p.all).toHaveBeenCalledTimes(1)
  expect(p.sidebar).not.toHaveBeenCalled()
})

it('hidden: only the side panel, at most once in a while, even if changes keep coming', () => {
  const { p, live } = page()
  p.hidden = true
  for (let ms = 0; ms < HIDDEN_MS; ms += 1000) {
    live.changed()
    vi.advanceTimersByTime(1000)
  }
  expect(p.sidebar).toHaveBeenCalledTimes(1)
  expect(p.all).not.toHaveBeenCalled()
})

it('back in view: everything, and nothing left waiting', () => {
  const { p, live } = page()
  p.hidden = true
  live.changed()
  p.hidden = false
  live.refresh()
  vi.advanceTimersByTime(HIDDEN_MS * 2)
  expect(p.all).toHaveBeenCalledTimes(1)
  expect(p.sidebar).not.toHaveBeenCalled()
})

it('stopped: nothing more', () => {
  const { p, live } = page()
  live.changed()
  live.stop()
  vi.advanceTimersByTime(HIDDEN_MS)
  expect(p.all).not.toHaveBeenCalled()
})

it('news a reload has already started after (your own action): not loaded again', () => {
  const { p, live } = page()
  live.changed()
  vi.advanceTimersByTime(50)
  p.reloaded = performance.now()
  vi.advanceTimersByTime(300)
  expect(p.all).not.toHaveBeenCalled()
})

it('news after that reload started: loaded again', () => {
  const { p, live } = page()
  live.changed()
  vi.advanceTimersByTime(50)
  p.reloaded = performance.now()
  vi.advanceTimersByTime(50)
  live.changed()
  vi.advanceTimersByTime(300)
  expect(p.all).toHaveBeenCalledTimes(1)
})

it('back in view: loaded, whatever was loaded just before', () => {
  const { p, live } = page()
  vi.advanceTimersByTime(10)
  p.reloaded = performance.now()
  live.refresh()
  live.changed()
  p.reloaded = performance.now() + 1
  vi.advanceTimersByTime(300)
  expect(p.all).toHaveBeenCalledTimes(1)
})

it('counts full reloads only, and puts the router back', () => {
  const invalidate = vi.fn()
  const router = { invalidate } as unknown as Parameters<typeof trackReloads>[0]
  const reloads = trackReloads(router)
  vi.advanceTimersByTime(10)
  void router.invalidate({ filter: (m) => m.routeId === '__root__' })
  expect(reloads.reloadedAt()).toBe(-1)
  void router.invalidate({ filter: notAgents })
  expect(reloads.reloadedAt()).toBe(performance.now())
  expect(invalidate).toHaveBeenCalledTimes(2)
  reloads.stop()
  expect(router.invalidate).toBe(invalidate)
})
