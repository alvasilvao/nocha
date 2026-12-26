// @vitest-environment happy-dom
// A letter typed on a page starts in its box (hooks/use-type-to-start.ts). The browser types the letter
// itself once the box has the focus, so here only the focus shows.
import { fireEvent, render, screen } from '@testing-library/react'
import { useRef, useState } from 'react'
import { describe, expect, it } from 'vitest'
import './ui'

const { useTypeToStart } = await import('#/hooks/use-type-to-start')

function Page({ dialog = false, on = true }: { dialog?: boolean; on?: boolean }) {
  const box = useRef<HTMLInputElement>(null)
  const [text, setText] = useState('')
  useTypeToStart(box, on)
  return (
    <>
      <input ref={box} aria-label="box" value={text} onChange={(e) => setText(e.target.value)} />
      <input aria-label="other" />
      {dialog && <div role="dialog" />}
    </>
  )
}
const box = () => screen.getByLabelText<HTMLInputElement>('box')
const press = (key: string, more = {}) => fireEvent.keyDown(document.body, { key, ...more })
const started = () => document.activeElement === box()

describe('typing on the page', () => {
  it.each(['b', 'B', 'ñ', '2', 'Dead', 'g'])('%s starts in the box', (key) => {
    render(<Page />)
    press(key)
    expect(started()).toBe(true)
  })
  it.each(['Enter', ' ', 'Escape', '+', '?', 'ArrowDown'])('%s does not', (key) => {
    render(<Page />)
    press(key)
    expect(started()).toBe(false)
  })
  it('leaves shortcuts, other boxes and dialogs alone', () => {
    const { rerender } = render(<Page />)
    press('k', { ctrlKey: true })
    fireEvent.keyDown(screen.getByLabelText('other'), { key: 'b' })
    rerender(<Page dialog />)
    press('b')
    expect(started()).toBe(false)
  })
  it('not while another box on the page has the letters', () => {
    render(<Page on={false} />)
    press('b')
    expect(started()).toBe(false)
  })
})
