// @vitest-environment happy-dom
// The page stays where it was when something opens or closes beside it (lib/keep-place.ts).
import { beforeEach, expect, it, vi } from 'vitest'
vi.doMock('#/lib/viewport', () => ({ isWide: () => true }))
const { keepPlace, onlySideChanged, onlyThreadChanged } = await import('#/lib/keep-place')

type Loc = { href: string; pathname: string; hash: string; search: { side?: string }; state: Record<string, unknown> }
const at = (side?: string, hash = 'm5'): Loc => ({ href: `/channels/x?${side ?? ''}#${hash}`, pathname: '/channels/x', hash, search: { side }, state: {} })
const on: Record<string, (e: object) => void> = {}
let top = 100
let pane: HTMLElement
const box = (t: number, height = 20) => ({ top: t, bottom: t + height, left: 0, width: 100 }) as DOMRect
beforeEach(() => {
  document.body.innerHTML = '<div id="pane"><p><img></p></div>'
  pane = document.getElementById('pane')!
  pane.getBoundingClientRect = () => box(0, 900)
  pane.scrollTop = 1000
  top = 100
  document.querySelector('img')!.getBoundingClientRect = () => box(top)
  keepPlace({ subscribe: (n: string, f: (e: object) => void) => (on[n] = f) } as never)
  document.querySelector('img')!.click()
})

it('what was clicked stays at its height, though the page is narrower and a live update comes meanwhile', () => {
  const to = at('a')
  on.onBeforeLoad({ fromLocation: at(), toLocation: to })
  on.onBeforeLoad({ fromLocation: to, toLocation: to })
  expect(to.state.__hashScrollIntoViewOptions).toBe(false)
  top = 460
  on.onRendered({})
  expect(pane.scrollTop).toBe(1360)
  // Once.
  on.onRendered({})
  expect(pane.scrollTop).toBe(1360)
})

it('another page, or another #place in it, scrolls as ever', () => {
  expect(onlySideChanged(at(), at('a', 'm6'))).toBe(false)
  expect(onlySideChanged(at('a'), { ...at(), pathname: '/todo' })).toBe(false)
  const to = at('a', 'm6')
  on.onBeforeLoad({ fromLocation: at(), toLocation: to })
  top = 460
  on.onRendered({})
  expect(to.state).toEqual({})
  expect(pane.scrollTop).toBe(1000)
})

it('a list stays where it was with a thread opened beside it, where the list is what scrolls', () => {
  pane.innerHTML = '<div id="list" style="overflow-y: auto"><p><img></p></div>'
  const img = document.querySelector('img')!
  img.getBoundingClientRect = () => box(top)
  img.click()
  on.onBeforeLoad({ fromLocation: at(), toLocation: { ...at(), href: '/channels/x/5', pathname: '/channels/x/5', hash: '' } })
  top = 1100
  on.onRendered({})
  expect(document.getElementById('list')!.scrollTop).toBe(1000)
  expect(pane.scrollTop).toBe(1000)
})

it('a thread closed by going Back leaves its list there; closed to its post, it goes to the post', () => {
  const list = { ...at(), state: { __TSR_index: 1 } }
  const thread = { ...at(), pathname: '/channels/x/5', state: { __TSR_index: 2 } }
  expect(onlyThreadChanged(list, thread)).toBe(true)
  expect(onlyThreadChanged(thread, list)).toBe(true)
  expect(onlyThreadChanged(thread, { ...list, state: { __TSR_index: 3 } })).toBe(false)
  expect(onlyThreadChanged(thread, { ...list, pathname: '/channels/y' })).toBe(false)
})
