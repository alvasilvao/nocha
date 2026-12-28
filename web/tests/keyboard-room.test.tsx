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
  const { unmount } = renderHook(() => useKeyboardSettle())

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
