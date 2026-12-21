// When an open page reloads after a live update (lib/live-refresh.ts).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { HIDDEN_MS, liveRefresh } from '#/lib/live-refresh'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

const page = () => {
  const p = { hidden: false, all: vi.fn(), sidebar: vi.fn() }
  return { p, live: liveRefresh({ all: p.all, sidebar: p.sidebar, hidden: () => p.hidden }) }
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
