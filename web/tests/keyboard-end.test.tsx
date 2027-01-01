// @vitest-environment happy-dom
// A tap in the reply box: as the keyboard comes up, the thread goes to its end (hooks/use-keyboard-end.ts).
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useKeyboardEnd } from '#/hooks/use-keyboard-end'

function Page() {
  const field = useRef<HTMLTextAreaElement>(null)
  useKeyboardEnd(field, true)
  return (
    <div data-testid="pane" style={{ overflowY: 'auto' }}>
      <textarea ref={field} />
    </div>
  )
}

const vv = Object.assign(new EventTarget(), { height: 800 })
const resize = (height: number) => {
  vv.height = height
  vv.dispatchEvent(new Event('resize'))
  vi.advanceTimersByTime(50)
}
const scrolled = () => {
  const pane = screen.getByTestId('pane')
  Object.defineProperty(pane, 'scrollHeight', { value: 2000, configurable: true })
  return vi.spyOn(pane, 'scrollTo').mockImplementation(() => {})
}

beforeEach(() => {
  vi.useFakeTimers()
  vv.height = 800
  vi.stubGlobal('visualViewport', vv)
  render(<Page />)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('goes to the end as the keyboard opens after a tap', () => {
  const to = scrolled()
  fireEvent.click(screen.getByRole('textbox'))
  expect(to).not.toHaveBeenCalled()
  resize(450)
  expect(to).toHaveBeenCalledWith({ top: 2000, behavior: 'instant' })
})

it('stays put for a focus without a tap, once I scroll, and later on', () => {
  const to = scrolled()
  screen.getByRole('textbox').focus()
  resize(450)
  resize(800)
  fireEvent.click(screen.getByRole('textbox'))
  fireEvent.touchStart(window)
  resize(450)
  resize(800)
  fireEvent.click(screen.getByRole('textbox'))
  vi.advanceTimersByTime(1500)
  resize(450)
  expect(to).not.toHaveBeenCalled()
})
