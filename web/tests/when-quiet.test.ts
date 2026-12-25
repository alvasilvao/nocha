// @vitest-environment happy-dom
// Work left until nothing is going on (lib/when-quiet.ts).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { whenQuiet } from '#/lib/when-quiet'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

it('waits for a pause in taps, then runs once', () => {
  const work = vi.fn()
  whenQuiet(work)
  for (let i = 0; i < 5; i++) {
    vi.advanceTimersByTime(1000)
    window.dispatchEvent(new Event('pointerdown'))
  }
  expect(work).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1500)
  window.dispatchEvent(new Event('pointerdown'))
  vi.advanceTimersByTime(10_000)
  expect(work).toHaveBeenCalledTimes(1)
})

it('can be cancelled', () => {
  const work = vi.fn()
  whenQuiet(work)()
  vi.advanceTimersByTime(10_000)
  expect(work).not.toHaveBeenCalled()
})
