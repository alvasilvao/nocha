// @vitest-environment happy-dom
// With the phone's keyboard up, bars along the bottom drop their room for the home bar (hooks/use-keyboard-settle.ts).
import { act, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useKeyboardSettle } from '#/hooks/use-keyboard-settle'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

it('marks the keyboard while it is up, and not for a focus alone', () => {
  vi.useFakeTimers()
  const vv = Object.assign(new EventTarget(), { height: window.innerHeight })
  vi.stubGlobal('visualViewport', vv)
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  const box = document.body.appendChild(document.createElement('textarea'))
  box.getClientRects = () => [{}] as unknown as DOMRectList
  const marked = () => document.documentElement.hasAttribute('data-keyboard')
  // As on an iPhone: innerHeight shrinks with what's visible.
  const full = window.innerHeight
  const height = (h: number) => {
    vv.height = h
    vi.stubGlobal('innerHeight', h)
    act(() => void vv.dispatchEvent(new Event('resize')))
  }
  const { unmount } = renderHook(() => useKeyboardSettle({ current: null }))

  box.focus()
  height(full)
  expect(marked()).toBe(false)
  height(full - 330)
  expect(marked()).toBe(true)

  // The focus gone: a moment later, even if iOS never says the height is back.
  box.blur()
  document.dispatchEvent(new Event('focusout'))
  expect(marked()).toBe(true)
  vi.advanceTimersByTime(1000)
  expect(marked()).toBe(false)

  box.focus()
  height(full - 331)
  expect(marked()).toBe(true)
  height(full)
  expect(marked()).toBe(false)
  unmount()
})

it('has a page left too short by the in-app browser measured again, its scroll kept', () => {
  vi.useFakeTimers()
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  vi.stubGlobal('visualViewport', Object.assign(new EventTarget(), { height: 926 }))
  vi.stubGlobal('innerHeight', 926)
  const shell = document.body.appendChild(document.createElement('div'))
  const pane = shell.appendChild(document.createElement('div'))
  pane.scrollTop = 240
  // As iOS: the height comes back once the shell has gone and come back, and its panes lose their scroll.
  let measured = 0
  let heals = true
  Object.defineProperty(shell, 'offsetHeight', {
    get: () => {
      if (shell.style.display !== 'none') return 0
      measured++
      pane.scrollTop = 0
      if (heals) vi.stubGlobal('innerHeight', 926)
      return 0
    },
  })
  const { unmount } = renderHook(() => useKeyboardSettle({ current: shell }))
  const comeBack = () => {
    window.dispatchEvent(new Event('focus'))
    vi.advanceTimersByTime(1000)
  }
  comeBack()
  expect(measured).toBe(0)

  vi.stubGlobal('innerHeight', 796)
  comeBack()
  expect(measured).toBe(1)
  expect(shell.style.display).toBe('')
  expect(pane.scrollTop).toBe(240)

  // Nothing said on the way back: the next touch.
  vi.stubGlobal('innerHeight', 796)
  document.dispatchEvent(new Event('touchend'))
  vi.advanceTimersByTime(1000)
  expect(measured).toBe(2)

  // No help: it gives up rather than do it at every touch.
  heals = false
  vi.stubGlobal('innerHeight', 796)
  for (let i = 0; i < 20; i++) {
    document.dispatchEvent(new Event('touchend'))
    vi.advanceTimersByTime(1000)
  }
  expect(measured).toBe(8)
  unmount()
})

it('fits a bottom reply box to the visible area as the keyboard opens and pans', () => {
  vi.useFakeTimers()
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  vi.stubGlobal('innerHeight', 844)
  const vv = Object.assign(new EventTarget(), { height: 844, pageTop: 0 })
  vi.stubGlobal('visualViewport', vv)
  const shell = document.body.appendChild(document.createElement('div'))
  const box = shell.appendChild(document.createElement('textarea'))
  box.dataset.chatInput = ''
  box.getClientRects = () => [{}] as unknown as DOMRectList
  const { unmount } = renderHook(() => useKeyboardSettle({ current: shell }))
  const height = () => shell.style.getPropertyValue('--chat-height')

  box.focus()
  vv.height = 504
  vv.dispatchEvent(new Event('resize'))
  expect(height()).toBe('504px')
  vv.pageTop = 120
  vv.dispatchEvent(new Event('scroll'))
  expect(shell.style.getPropertyValue('--chat-top')).toBe('120px')
  expect(height()).toBe('504px')

  vv.height = 844
  vv.dispatchEvent(new Event('resize'))
  expect(height()).toBe('')
  expect(shell.style.getPropertyValue('--chat-top')).toBe('')

  delete box.dataset.chatInput
  vv.height = 504
  vv.dispatchEvent(new Event('resize'))
  expect(height()).toBe('')
  unmount()
})
