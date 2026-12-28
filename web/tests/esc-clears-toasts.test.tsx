// @vitest-environment happy-dom
// Esc clears the toasts before it does anything else (hooks/use-esc-clears-toasts.ts), with the real sonner.
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, expect, it, vi } from 'vitest'
import { useEscClearsToasts } from '#/hooks/use-esc-clears-toasts'

const page = vi.fn()
const box = vi.fn()
function Page() {
  useEscClearsToasts()
  return <input aria-label="box" onKeyDown={box} />
}
const esc = (more = {}) => fireEvent.keyDown(screen.getByLabelText('box'), { key: 'Escape', ...more })

document.addEventListener('keydown', page, true)
afterEach(() => {
  cleanup()
  toast.dismiss()
  vi.clearAllMocks()
})

it('clears every toast, and only the next Esc reaches the page', () => {
  render(<Page />)
  toast('One')
  toast('Two')
  esc()
  expect(toast.getToasts()).toHaveLength(0)
  expect(page).not.toHaveBeenCalled()
  expect(box).not.toHaveBeenCalled()
  esc()
  expect(page).toHaveBeenCalledOnce()
  expect(box).toHaveBeenCalledOnce()
})

it('leaves Shift+Esc and an Esc that ends a composed letter alone', () => {
  render(<Page />)
  toast('One')
  esc({ shiftKey: true })
  esc({ isComposing: true })
  expect(toast.getToasts()).toHaveLength(1)
  expect(box).toHaveBeenCalledTimes(2)
})
