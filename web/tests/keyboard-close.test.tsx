// @vitest-environment happy-dom
// Putting the phone's keyboard away: a drag down from the reply box, or a tap on a post (hooks/use-keyboard-close.ts).
import { cleanup, render, screen } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { useKeyboardClose } from '#/hooks/use-keyboard-close'

function Page() {
  const box = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  useKeyboardClose(box, field)
  return (
    <>
      <article>
        <p>Post</p>
        <a href="/x">Link</a>
      </article>
      <div ref={box}>
        <textarea ref={field} defaultValue="Hello" />
      </div>
    </>
  )
}

const send = (el: Element, type: string, x: number, y: number) => {
  const e = new Event(type, { bubbles: true, cancelable: true })
  Object.assign(e, { touches: type === 'touchend' ? [] : [{ clientX: x, clientY: y }] })
  el.dispatchEvent(e)
  return e.defaultPrevented
}
/** Whether the lifted finger's click was held back. */
const drag = (el: Element, dx: number, dy: number) => {
  send(el, 'touchstart', 100, 100)
  for (const part of [0.25, 0.5, 1]) if (dx || dy) send(el, 'touchmove', 100 + dx * part, 100 + dy * part)
  return send(el, 'touchend', 0, 0)
}
const field = () => screen.getByRole<HTMLTextAreaElement>('textbox')
const up = () => document.activeElement === field()

beforeEach(() => {
  render(<Page />)
  document.documentElement.setAttribute('data-keyboard', '')
  field().focus()
})
afterEach(() => {
  cleanup()
  document.documentElement.removeAttribute('data-keyboard')
})

it('a drag down from the box closes it, the text kept; up, sideways or a little doesn’t', () => {
  for (const [dx, dy] of [[0, -80], [80, 20], [0, 16]]) {
    drag(field(), dx, dy)
    expect(up()).toBe(true)
  }
  drag(field(), 5, 80)
  expect(up()).toBe(false)
  expect(field().value).toBe('Hello')
})

it('a long text scrolled down in the box scrolls instead', () => {
  field().scrollTop = 40
  drag(field(), 0, 80)
  expect(up()).toBe(true)
})

it('a tap on a post closes it and does nothing else; a scroll or a link leaves it up', () => {
  const post = screen.getByText('Post')
  expect(drag(post, 0, 80)).toBe(false)
  expect(up()).toBe(true)
  expect(drag(screen.getByText('Link'), 0, 0)).toBe(false)
  expect(up()).toBe(true)
  expect(drag(post, 0, 0)).toBe(true)
  expect(up()).toBe(false)
})

it('with no keyboard on screen a tap on a post is the post’s', () => {
  document.documentElement.removeAttribute('data-keyboard')
  expect(drag(screen.getByText('Post'), 0, 0)).toBe(false)
  expect(up()).toBe(true)
})
