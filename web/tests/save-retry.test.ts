import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { retryWhileOffline, SAVE_RETRY_MS } from '#/lib/save-retry'

describe('a save that found Nocha not answering', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('is tried again a while later', () => {
    const save = vi.fn()
    retryWhileOffline('offline', save)
    vi.advanceTimersByTime(SAVE_RETRY_MS - 1)
    expect(save).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('is not tried once cancelled (the note was left, or the status changed)', () => {
    const save = vi.fn()
    retryWhileOffline('offline', save)!()
    vi.advanceTimersByTime(SAVE_RETRY_MS * 2)
    expect(save).not.toHaveBeenCalled()
  })

  it('nothing to try in any other status', () => {
    const save = vi.fn()
    for (const s of ['saved', 'unsaved', 'saving', 'error']) expect(retryWhileOffline(s, save)).toBeUndefined()
    vi.advanceTimersByTime(SAVE_RETRY_MS * 2)
    expect(save).not.toHaveBeenCalled()
  })
})
