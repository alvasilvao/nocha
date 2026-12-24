import { describe, expect, it } from 'vitest'
import { trackVersion } from '#/lib/note-version'
import { readStamp } from '#/server/hash.server'

const v = (hash: string, at: number) => ({ hash, at })

describe('the version a note editor is on', () => {
  it('takes in a change made elsewhere', () => {
    const t = trackVersion(v('a', 1))
    expect(t.isNews(v('b', 2))).toBe(true)
  })

  it('ignores a reload from before a save, even of a version it never held', () => {
    const t = trackVersion(v('a', 1))
    // Changed outside (b, reload read at 2); a save at 3 merges it in; the reload arrives after.
    t.moveTo(v('b+mine', 3))
    expect(t.isNews(v('b', 2))).toBe(false)
    expect(t.hash).toBe('b+mine')
  })

  it('ignores one from before a later reload of the same text', () => {
    const t = trackVersion(v('a', 1))
    expect(t.isNews(v('a', 5))).toBe(false)
    expect(t.isNews(v('b', 3))).toBe(false)
  })

  it('takes in a change read after the save', () => {
    const t = trackVersion(v('a', 1))
    t.moveTo(v('mine', 3))
    expect(t.isNews(v('c', 4))).toBe(true)
  })

  it('doesn’t go back to a version it moved past', () => {
    const t = trackVersion(v('a', 1))
    t.moveTo(v('b', 2))
    expect(t.isNews(v('a', 3))).toBe(false)
  })

  it('stamps each read after the one before', () => {
    const first = readStamp()
    expect(readStamp()).toBeGreaterThan(first)
  })
})
