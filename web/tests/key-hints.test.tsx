// @vitest-environment happy-dom
// The keys shown while ⌘/Ctrl is held (hooks/use-go-keys.ts, components/KeyHints.tsx).
import { act, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { router } from './ui'

const { QuickSwitcher } = await import('#/components/QuickSwitcher')

const down = (key: string, more = {}) => fireEvent.keyDown(document.body, { key, ...more })
const up = (key: string) => fireEvent.keyUp(document.body, { key })
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms))
const phase = () => document.querySelector('[data-key-hints]')?.getAttribute('data-key-hints') ?? null
const hold = () => {
  down('Control', { ctrlKey: true })
  wait(600)
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue('Linux x86_64')
  render(<QuickSwitcher channels={[]} stars={[]} sections={[]} notes={[]} runner />)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('holding ⌘/Ctrl', () => {
  it('shows the keys after a moment, until let go', () => {
    down('Control', { ctrlKey: true })
    wait(300)
    expect(phase()).toBeNull()
    wait(300)
    expect(phase()).toBe('held')
    up('Control')
    expect(phase()).toBeNull()
  })
  it('not on the way to a shortcut, and never in its way', () => {
    down('Control', { ctrlKey: true })
    expect(down('c', { ctrlKey: true })).toBe(true)
    wait(1000)
    expect(phase()).toBeNull()
  })
  it('not with another modifier', () => {
    down('Control', { ctrlKey: true })
    down('Shift', { ctrlKey: true, shiftKey: true })
    wait(1000)
    expect(phase()).toBeNull()
  })
  it.each([
    ['a click', () => fireEvent.pointerDown(document.body)],
    ['the wheel', () => fireEvent.wheel(document.body)],
    ['another window', () => fireEvent.blur(window)],
    ['a key', () => down('c', { ctrlKey: true })],
  ])('%s puts them away', (_, act) => {
    hold()
    expect(phase()).toBe('held')
    act()
    expect(phase()).toBeNull()
  })
})

describe('then G', () => {
  it('shows the letters once let go, and one goes there', () => {
    hold()
    down('g', { ctrlKey: true })
    expect(phase()).toBe('armed')
    wait(5000)
    up('Control')
    expect(phase()).toBe('go')
    down('t')
    expect(phase()).toBeNull()
    expect(router.navigate).toHaveBeenLastCalledWith({ to: '/todo' })
  })
  it('typed fast, no hints; waiting, they come', () => {
    const g = () => {
      down('Control', { ctrlKey: true })
      down('g', { ctrlKey: true })
      up('Control')
    }
    g()
    wait(100)
    down('t')
    wait(1000)
    expect(phase()).toBeNull()
    g()
    wait(300)
    expect(phase()).toBe('go')
  })
  it('Esc or time puts the letters away', () => {
    const go = () => {
      hold()
      down('g', { ctrlKey: true })
      up('Control')
    }
    go()
    expect(down('Escape')).toBe(false)
    expect(phase()).toBeNull()
    go()
    wait(3100)
    expect(phase()).toBeNull()
    expect(down('t')).toBe(true)
    expect(router.navigate).not.toHaveBeenCalled()
  })
})
