// @vitest-environment happy-dom
// The phone's gestures: a long-press (hooks/use-long-press.ts), a sideways swipe between tabs
// (use-tab-swipe.ts) and a swipe back (use-edge-swipe-back.ts). What starts one, what doesn't, and where it goes.
import { router } from './ui'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useRef } from 'react'
import { useEdgeSwipeBack } from '#/hooks/use-edge-swipe-back'
import { useLongPress } from '#/hooks/use-long-press'
import { useTabSwipe } from '#/hooks/use-tab-swipe'
import { tabLink, tabPaths } from '#/lib/page-transition'
import { PHONE_LAYOUT } from '#/lib/viewport'

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

describe('a long-press', () => {
  const pressed = vi.fn()
  const clicked = vi.fn()
  function Row() {
    const ref = useLongPress<HTMLDivElement>((link, target, at) => pressed(link?.getAttribute('href') ?? null, target?.textContent, at))
    return (
      <div ref={ref} onClick={clicked}>
        <p>words</p>
        <a href="/x">link</a>
        <button type="button">own</button>
      </div>
    )
  }
  const down = (text: string, over: object = {}) => fireEvent.pointerDown(screen.getByText(text), { pointerType: 'touch', isPrimary: true, clientX: 20, clientY: 30, ...over })
  beforeEach(() => {
    pressed.mockReset()
    clicked.mockReset()
    render(<Row />)
  })

  it('held 300 ms, says what’s under the finger, and the click after it is swallowed', async () => {
    down('link')
    await wait(200)
    expect(pressed).not.toHaveBeenCalled()
    await waitFor(() => expect(pressed).toHaveBeenCalledExactlyOnceWith('/x', 'link', { x: 20, y: 30, mouse: false }))
    fireEvent.click(screen.getByText('words'))
    expect(clicked).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('words'))
    expect(clicked).toHaveBeenCalledOnce()
  })

  it.each([
    ['lifted early', () => fireEvent.pointerUp(screen.getByText('words'))],
    ['moved over 10 px', () => fireEvent.pointerMove(screen.getByText('words'), { clientX: 20, clientY: 41 })],
    ['taken by a scroll', () => fireEvent.pointerCancel(screen.getByText('words'))],
  ])('%s: none', async (_what, then) => {
    down('words')
    then()
    await wait(350)
    expect(pressed).not.toHaveBeenCalled()
  })

  it('a finger that trembles still presses', async () => {
    down('words')
    fireEvent.pointerMove(screen.getByText('words'), { clientX: 26, clientY: 36 })
    await waitFor(() => expect(pressed).toHaveBeenCalledOnce())
  })

  it('not on a button, nor with a mouse; a right-click is one at once', async () => {
    down('own')
    down('words', { pointerType: 'mouse' })
    await wait(350)
    expect(pressed).not.toHaveBeenCalled()
    fireEvent.contextMenu(screen.getByText('words'), { clientX: 1, clientY: 2 })
    expect(pressed).toHaveBeenCalledExactlyOnceWith(null, 'words', { x: 1, y: 2, mouse: true })
  })

  it('the phone’s own menu after a touch is dropped', () => {
    down('words')
    fireEvent.pointerUp(screen.getByText('words'))
    expect(fireEvent.contextMenu(screen.getByText('words'))).toBe(false)
    expect(pressed).not.toHaveBeenCalled()
  })
})

// ── Swipes ────────────────────────────────────────────────────────────────────────────────────

let clock = 0
/** A touch moving through `points` on `el`, `ms` between them, then lifted. Whether each move was kept from scrolling. */
function drag(el: Element, points: [number, number][], ms = 100) {
  const send = (type: string, touches: object[]) => {
    const e = new Event(type, { bubbles: true, cancelable: true })
    Object.defineProperties(e, { touches: { value: touches }, timeStamp: { value: (clock += ms) } })
    el.dispatchEvent(e)
    return e.defaultPrevented
  }
  const at = ([clientX, clientY]: [number, number]) => [{ clientX, clientY }]
  send('touchstart', at(points[0]))
  const kept = points.slice(1).map((p) => send('touchmove', at(p)))
  send('touchend', [])
  return kept
}

/** The screen: a phone's, in the installed app or a browser tab, showing `path`. */
function phone({ path = '/', app = true, narrow = true } = {}) {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('standalone') ? app : q === PHONE_LAYOUT ? narrow : false, addEventListener() {}, removeEventListener() {} }))
  vi.stubGlobal('innerWidth', 400)
  router.state.matches = [{ pathname: path }]
}

beforeEach(() => {
  Element.prototype.animate = vi.fn(() => ({ finished: Promise.resolve() })) as unknown as Element['animate']
  Element.prototype.getAnimations = () => []
})
afterEach(() => vi.unstubAllGlobals())

describe('swiping between tabs', () => {
  function Tabs() {
    const home = useRef<HTMLDivElement>(null)
    const page = useRef<HTMLDivElement>(null)
    useTabSwipe(home, page)
    return (
      <>
        <div ref={home}>home</div>
        <div ref={page}>
          page <span data-no-swipe="">row</span> <span data-period-swipe="">days</span>
        </div>
      </>
    )
  }
  const start = (o?: Parameters<typeof phone>[0]) => {
    phone(o)
    render(<Tabs />)
  }
  const went = () => router.navigate.mock.calls.map((c) => (c as unknown as [{ to: string }])[0].to)

  it('left past a third opens the next tab; right, the one before', () => {
    start({ path: tabPaths()[1] })
    const page = screen.getByText(/^page/)
    expect(drag(page, [[300, 200], [280, 202], [150, 205]])).toEqual([true, true])
    drag(page, [[100, 200], [120, 200], [250, 200]])
    expect(went()).toEqual([tabLink(tabPaths()[2]).to, tabPaths()[0]])
  })

  it('a short one springs back; a flick doesn’t have to go far', async () => {
    start({ path: tabPaths()[1] })
    const page = screen.getByText(/^page/)
    drag(page, [[300, 200], [280, 200], [250, 200]])
    expect(went()).toEqual([])
    await wait(0)
    drag(page, [[300, 200], [280, 200], [250, 200]], 10)
    expect(went()).toEqual([tabLink(tabPaths()[2]).to])
  })

  it('has to be twice as sideways as vertical: else it’s a scroll, to its end', () => {
    start({ path: tabPaths()[1] })
    expect(drag(screen.getByText(/^page/), [[300, 200], [285, 210], [100, 210]])).toEqual([false, false])
    expect(went()).toEqual([])
  })

  it('past the first tab the page only gives a little', async () => {
    start({ path: '/' })
    const home = screen.getByText('home')
    drag(home, [[100, 200], [150, 200], [380, 200]])
    expect(went()).toEqual([])
    const [frames] = vi.mocked(home.animate).mock.calls[0]
    expect((frames as Keyframe[])[0].transform).toBe('translateX(60px)')
  })

  it('not on a row with a swipe of its own, off the tabs, or on a wide screen', () => {
    const far: [number, number][] = [[300, 200], [280, 200], [100, 200]]
    start({ path: tabPaths()[1] })
    drag(screen.getByText('row'), far)
    drag(screen.getByText('days'), far)
    router.state.matches = [{ pathname: '/channels/italian' }]
    drag(screen.getByText('row').parentElement!, far)
    phone({ path: tabPaths()[1], narrow: false })
    drag(screen.getByText('row').parentElement!, far)
    expect(went()).toEqual([])
  })

  it('the edges are Safari’s in a browser tab; in the app, also the calendar’s days swipe there', () => {
    const edge: [number, number][] = [[390, 200], [370, 200], [150, 200]]
    start({ path: tabPaths()[1], app: false })
    drag(screen.getByText(/^page/), edge)
    expect(went()).toEqual([])
    phone({ path: tabPaths()[1] })
    drag(screen.getByText('days'), edge)
    expect(went()).toEqual([tabLink(tabPaths()[2]).to])
  })
})

describe('swiping back', () => {
  function Page() {
    const page = useRef<HTMLDivElement>(null)
    const under = useRef<HTMLDivElement>(null)
    useEdgeSwipeBack(page, under)
    return (
      <>
        <div ref={under}>list</div>
        <div ref={page}>
          page <span data-swipe-close="">thread</span> <input aria-label="field" />
        </div>
      </>
    )
  }
  const start = (o: Parameters<typeof phone>[0] = {}) => {
    phone({ path: '/channels/italian', ...o })
    render(<Page />)
  }
  const back = () => router.navigate.mock.calls.length + router.history.back.mock.calls.length

  it('right past a third goes back, the list under it', async () => {
    start()
    drag(screen.getByText(/^page/), [[200, 200], [220, 200], [380, 200]])
    expect(screen.getByText('list').style.position).toBe('fixed')
    await waitFor(() => expect(router.navigate).toHaveBeenCalledExactlyOnceWith({ to: '/' }))
  })

  it('a short one springs back, and the next still works', async () => {
    start()
    const page = screen.getByText(/^page/)
    drag(page, [[200, 200], [220, 200], [260, 200]])
    await waitFor(() => expect(page.getAttribute('style')).toBeNull())
    expect(back()).toBe(0)
    drag(page, [[200, 200], [220, 200], [380, 200]])
    await waitFor(() => expect(back()).toBe(1))
  })

  it('from the edge a slanted drag counts; further in it’s a scroll', async () => {
    start()
    const page = screen.getByText(/^page/)
    drag(page, [[200, 200], [215, 212], [380, 212]])
    await wait(20)
    expect(back()).toBe(0)
    drag(page, [[10, 200], [25, 212], [300, 212]])
    await waitFor(() => expect(back()).toBe(1))
  })

  it('not in a field being typed in, a thread over its channel, a tab page, or a browser tab', async () => {
    const far: [number, number][] = [[200, 200], [220, 200], [390, 200]]
    start()
    screen.getByLabelText('field').focus()
    drag(screen.getByLabelText('field'), far)
    drag(screen.getByText('thread'), far)
    router.state.matches = [{ pathname: '/' }]
    drag(screen.getByText(/^page/), far)
    await wait(20)
    expect(back()).toBe(0)
  })

  it('not while text is selected (its handles being dragged), from the edge either; once it isn’t, again', async () => {
    start()
    const page = screen.getByText(/^page/)
    const selection = vi.spyOn(document, 'getSelection').mockReturnValue({ isCollapsed: false } as Selection)
    expect(drag(page, [[200, 200], [220, 200], [390, 200]])).toEqual([false, false])
    drag(page, [[10, 200], [30, 200], [390, 200]])
    await wait(20)
    expect(back()).toBe(0)
    selection.mockRestore()
    drag(page, [[200, 200], [220, 200], [390, 200]])
    await waitFor(() => expect(back()).toBe(1))
  })

  it('Safari’s own swipe is left alone', async () => {
    start({ app: false })
    drag(screen.getByText(/^page/), [[200, 200], [220, 200], [390, 200]])
    await wait(20)
    expect(back()).toBe(0)
  })
})
