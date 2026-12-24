// The stream of live updates comes back by itself (lib/live-events.ts).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { liveEvents, RETRY_MAX_MS, RETRY_MS } from '#/lib/live-events'

class Fake {
  static CLOSED = 2
  static all: Fake[] = []
  readyState = 0
  onmessage?: () => void
  onopen?: () => void
  onerror?: () => void
  constructor() {
    Fake.all.push(this)
  }
  addEventListener() {}
  close() {
    this.readyState = 2
  }
  open() {
    this.readyState = 1
    this.onopen?.()
  }
  /** Dropped (the browser reopens it), or refused (it gives up). */
  fail(state: 0 | 2) {
    this.readyState = state
    this.onerror?.()
  }
}
const last = () => Fake.all.at(-1)!
const start = () => {
  const on = { message: vi.fn(), build: vi.fn(), back: vi.fn() }
  return { on, live: liveEvents('/api/events', on) }
}

beforeEach(() => {
  vi.useFakeTimers()
  Fake.all = []
  vi.stubGlobal('EventSource', Fake)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('refused: opened again, waiting longer each time up to a limit, then as new once it opens', () => {
  const { on } = start()
  last().open()
  expect(on.back).not.toHaveBeenCalled()
  for (let i = 0, wait = RETRY_MS; i < 10; i++, wait = Math.min(wait * 2, RETRY_MAX_MS)) {
    last().fail(2)
    vi.advanceTimersByTime(wait - 1)
    expect(Fake.all).toHaveLength(i + 1)
    vi.advanceTimersByTime(1)
    expect(Fake.all).toHaveLength(i + 2)
  }
  last().open()
  expect(on.back).toHaveBeenCalledTimes(1)
  last().fail(2)
  vi.advanceTimersByTime(RETRY_MS)
  expect(Fake.all).toHaveLength(12)
})

it('dropped: left to the browser, and what was missed is loaded when it’s back', () => {
  const { on } = start()
  last().open()
  last().fail(0)
  vi.advanceTimersByTime(RETRY_MAX_MS)
  expect(Fake.all).toHaveLength(1)
  last().open()
  expect(on.back).toHaveBeenCalledTimes(1)
})

it('tried at once when asked, only if it was waiting; stopped, never again', () => {
  const { live } = start()
  live.retry()
  expect(Fake.all).toHaveLength(1)
  last().fail(2)
  live.retry()
  expect(Fake.all).toHaveLength(2)
  last().fail(2)
  live.stop()
  live.retry()
  vi.advanceTimersByTime(RETRY_MAX_MS)
  expect(Fake.all).toHaveLength(2)
})
