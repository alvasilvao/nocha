// ⌃⌘ or Ctrl+Alt with a letter (lib/go-keys.ts): each place, case, and Schedule only with a runner.
import { describe, expect, it } from 'vitest'
import { GO_KEYS, SPEAK_KEY, goTarget } from '#/lib/go-keys'

describe('go keys', () => {
  it('goes to each place', () => {
    expect(goTarget('h', true)).toBe('/')
    expect(goTarget('c', true)).toBe('/calendar')
    expect(goTarget('O', true)).toBe('/todo')
    expect(goTarget('j', true)).toBe('/channels/journal')
    expect(goTarget('m', true)).toBe('/threads')
    expect(goTarget(',', true)).toBe('/settings')
    expect(goTarget('?', true)).toBe('/help')
    expect(goTarget('/', true)).toBe('/help')
  })
  it('leaves Schedule out without a runner', () => {
    expect(goTarget('a', true)).toBe('/agents')
    expect(goTarget('a', false)).toBeNull()
  })
  it('leaves the system its own letters', () => {
    for (const k of 'dfqtl') expect(goTarget(k, true)).toBeNull()
  })
  it('ignores other keys, and no key is used twice', () => {
    expect(goTarget('x', true)).toBeNull()
    expect(new Set([SPEAK_KEY, ...GO_KEYS.map((g) => g.key)]).size).toBe(GO_KEYS.length + 1)
  })
})
