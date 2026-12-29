// @vitest-environment happy-dom
// The Journal's days change height as they're clicked: what's being read, or was pressed, stays put (hooks/use-near.ts).
import { act, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { placed, useNear } from '#/hooks/use-near'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function Day({ id }: { id: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useNear(ref)
  return <div ref={ref} id={id}><p className="cm-line">{id}</p></div>
}

// Two days in a box 900 high, one under the other, each with its line at its top.
const heights = { a: 1000, b: 1000 }
let box: HTMLElement
let root: Root
let resized: () => void
const topOf = (id: string) => (id === 'a' ? 0 : heights.a) - box.scrollTop
const rect = (top: number, height: number) => ({ top, bottom: top + height, left: 0, width: 100, height }) as DOMRect
const press = (id: string) => document.querySelector(`#${id} p`)!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
const scrolledTo = (y: number) => {
  box.scrollTop = y
  box.dispatchEvent(new Event('scroll'))
}

beforeEach(async () => {
  Object.assign(heights, { a: 1000, b: 1000 })
  vi.stubGlobal('ResizeObserver', class { constructor(f: () => void) { resized = f } observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} })
  document.body.innerHTML = '<div id="box" style="overflow-y: auto"></div>'
  box = document.getElementById('box')!
  box.getBoundingClientRect = () => rect(0, 900)
  Object.defineProperty(box, 'clientHeight', { value: 900 })
  root = createRoot(box)
  await act(async () => root.render(<><Day id="a" /><Day id="b" /></>))
  for (const id of ['a', 'b'] as const) {
    const el = document.getElementById(id)!
    Object.defineProperty(el, 'offsetHeight', { get: () => heights[id] })
    el.getBoundingClientRect = () => rect(topOf(id), heights[id])
    el.querySelector('p')!.getBoundingClientRect = () => rect(topOf(id), 20)
  }
  window.dispatchEvent(new Event('wheel'))
  scrolledTo(500)
  placed()
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.unstubAllGlobals()
})

it('the line pressed stays put as the day above it gets shorter', () => {
  press('b')
  heights.a = 962
  resized()
  expect(topOf('b')).toBe(500)
})

it('already put back in place by the page or the editor, it is not moved once more', () => {
  press('b')
  heights.a = 1300
  scrolledTo(800)
  resized()
  expect(box.scrollTop).toBe(800)
})

it('placed by lib/keep-place.ts with nothing pressed, neither', () => {
  heights.a = 1300
  box.scrollTop = 800
  placed()
  box.dispatchEvent(new Event('scroll'))
  resized()
  expect(box.scrollTop).toBe(800)
})

it('scrolled since, by the wheel or a phone’s keyboard, it is not taken back to where it was pressed', () => {
  press('b')
  scrolledTo(700)
  heights.a = 962
  resized()
  expect(topOf('b')).toBe(300)
  window.dispatchEvent(new Event('wheel'))
  scrolledTo(762)
  expect(box.scrollTop).toBe(762)
})

it('two lines of a day changing as much, one up and one down, move the line pressed no more than one does', async () => {
  press('b')
  // Moved, with no height told of.
  let off = -23
  document.querySelector('#b p')!.getBoundingClientRect = () => rect(topOf('b') + off, 20)
  await vi.waitFor(() => expect(box.scrollTop).toBe(477))
  off = 0
})

it('while the page moves its scrollTop is left alone, which would stop it; at rest the shift becomes scrollTop', async () => {
  const margin = () => parseFloat(box.style.marginTop) || 0
  document.querySelector<HTMLElement>('#b p')!.getBoundingClientRect = () => rect(topOf('b') + margin(), 20)
  window.dispatchEvent(new Event('wheel'))
  scrolledTo(480)
  heights.a = 1200
  resized()
  expect(box.scrollTop).toBe(480)
  expect(margin()).toBe(-200)
  await vi.waitFor(() => expect(box.scrollTop).toBe(680))
  expect(margin()).toBe(0)
})
