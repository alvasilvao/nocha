// @vitest-environment happy-dom
// ⌃⌘ or Ctrl+Alt with a place's letter, and the letters shown while the two are held (hooks/use-go-keys.ts,
// components/KeyHints.tsx).
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { router } from './ui'

const { onOpenCapture } = await import('#/lib/open-capture')
const { QuickSwitcher } = await import('#/components/QuickSwitcher')

const down = (key: string, more = {}) => fireEvent.keyDown(document.activeElement ?? document.body, { key, ...more })
const up = (key: string, more = {}) => fireEvent.keyUp(document.body, { key, ...more })
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms))
const shown = () => !!document.querySelector('[data-key-hints]')
const MAC = { ctrlKey: true, metaKey: true }
const PC = { ctrlKey: true, altKey: true }

const used = vi.fn()
const on = (platform: string) => {
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform)
  render(
    <>
      <input aria-label="box" />
      <QuickSwitcher channels={[]} stars={[]} sections={[]} notes={[]} runner onUsed={used} />
    </>,
  )
}
beforeEach(() => {
  vi.useFakeTimers()
  used.mockClear()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe.each([
  ['Mac', 'MacIntel', MAC, 'Meta', PC],
  ['Linux', 'Linux x86_64', PC, 'Alt', MAC],
])('on %s', (_, platform, both, second, others) => {
  beforeEach(() => on(platform))
  const hold = () => {
    down('Control', { ctrlKey: true })
    down(second, both)
    wait(200)
  }

  it('the two held show the letters, until one is let go', () => {
    down('Control', { ctrlKey: true })
    wait(1000)
    expect(shown()).toBe(false)
    down(second, both)
    wait(200)
    expect(shown()).toBe(true)
    up(second, { ctrlKey: true })
    expect(shown()).toBe(false)
  })
  it('a letter goes to its place, and another after it, from a text box too', () => {
    screen.getByLabelText('box').focus()
    hold()
    expect(down('o', both)).toBe(false)
    expect(router.navigate).toHaveBeenLastCalledWith({ href: '/todo' })
    expect(shown()).toBe(false)
    down('c', both)
    expect(router.navigate).toHaveBeenLastCalledWith({ href: '/calendar' })
    down('Shift', { ...both, shiftKey: true })
    down('?', { ...both, shiftKey: true })
    expect(router.navigate).toHaveBeenLastCalledWith({ href: '/help' })
  })
  it('by the key itself where the two make it another character', () => {
    down('©', { ...both, code: 'KeyC' })
    expect(router.navigate).toHaveBeenLastCalledWith({ href: '/calendar' })
  })
  it('says which were used, for Learn the shortcuts in Finish setting up', () => {
    down('Control', { ctrlKey: true })
    expect(used).not.toHaveBeenCalled()
    hold()
    expect(used.mock.calls).toEqual([['letters']])
    up(second)
    down('k', { ctrlKey: true })
    expect(used).toHaveBeenLastCalledWith('jump')
  })
  it('typed fast, no letters shown', () => {
    down(second, both)
    down('h', both)
    wait(1000)
    expect(shown()).toBe(false)
    expect(router.navigate).toHaveBeenCalledTimes(1)
  })
  it('leaves everything else alone', () => {
    for (const mods of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, others, { ...both, shiftKey: true }]) expect(down('c', mods)).toBe(true)
    expect(down('g', { ctrlKey: true })).toBe(true)
    expect(down('t', both)).toBe(true)
    expect(router.navigate).not.toHaveBeenCalled()
  })
  it('a click or another window puts them away', () => {
    hold()
    fireEvent.pointerDown(document.body)
    expect(shown()).toBe(false)
    hold()
    fireEvent.blur(window)
    expect(shown()).toBe(false)
  })
})

it('AltGr, which Windows says is Ctrl+Alt, still types', () => {
  on('Win32')
  down('Control', { ctrlKey: true, code: 'ControlLeft' })
  down('Alt', { ...PC, code: 'AltRight' })
  wait(1000)
  expect(shown()).toBe(false)
  expect(down('€', { ...PC, code: 'KeyE' })).toBe(true)
  up('Alt', { code: 'AltRight' })
  down('Alt', { ...PC, code: 'AltLeft' })
  expect(down('€', { ...PC, code: 'KeyE' })).toBe(false)
  expect(router.navigate).toHaveBeenLastCalledWith({ href: '/folders' })
})

describe('Write and Speak', () => {
  const way = vi.fn()
  let off = () => {}
  const start = (voice: boolean) => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('Linux x86_64')
    way.mockClear()
    off = onOpenCapture(way)
    render(<QuickSwitcher channels={[]} stars={[]} sections={[]} notes={[]} runner voice={voice} />)
  }
  afterEach(() => off())

  it('K speaks at once; held down, once', () => {
    start(true)
    expect(down('k', PC)).toBe(false)
    expect(down('k', { ...PC, repeat: true })).toBe(false)
    expect(way.mock.calls).toEqual([['speak']])
  })
  it('without voice, K is left alone and Speak isn’t listed', () => {
    start(false)
    expect(down('k', PC)).toBe(true)
    expect(way).not.toHaveBeenCalled()
    down('k', { ctrlKey: true })
    expect(screen.getByRole('option', { name: /Write/ })).toBeTruthy()
    expect(screen.queryByRole('option', { name: /Speak/ })).toBeNull()
  })
  it('from the switcher, once it has closed', async () => {
    start(true)
    down('k', { ctrlKey: true })
    fireEvent.change(screen.getByLabelText('Jump to', { selector: 'input' }), { target: { value: 'voice' } })
    way.mockImplementation(() => expect(screen.queryByRole('dialog')).toBeNull())
    fireEvent.keyDown(screen.getByLabelText('Jump to', { selector: 'input' }), { key: 'Enter' })
    await act(async () => void (await vi.advanceTimersByTimeAsync(500)))
    expect(way.mock.calls).toEqual([['speak']])
  })
})
