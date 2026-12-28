// The swipes' shared parts (lib/swipe.ts): following one touch, its speed, and when a drag right is a swipe back.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { backCommits, backDrag, cardCommits, cardDrag, followTouch, trackSpeed } from '#/lib/swipe'

describe('followTouch', () => {
  it('hears the touch on the element it came down on until unlisten, and only there', () => {
    const seen: string[] = []
    const { listen, unlisten } = followTouch(
      () => seen.push('move'),
      () => seen.push('end'),
    )
    const a = new EventTarget()
    const b = new EventTarget()
    listen(a)
    a.dispatchEvent(new Event('touchmove'))
    a.dispatchEvent(new Event('touchcancel'))
    listen(b) // a new touch: the old element is let go
    a.dispatchEvent(new Event('touchmove'))
    b.dispatchEvent(new Event('touchend'))
    unlisten()
    b.dispatchEvent(new Event('touchmove'))
    expect(seen).toEqual(['move', 'end', 'end'])
  })
})

describe('trackSpeed', () => {
  it('smooths the speed over moves', () => {
    const s = { lastX: 0, lastT: 0, v: 0 }
    trackSpeed(s, 10, 10)
    expect(s.v).toBeCloseTo(0.8)
    trackSpeed(s, 20, 20)
    expect(s.v).toBeCloseTo(0.96)
    trackSpeed(s, 30, 20) // same instant: speed kept, position moves on
    expect(s).toMatchObject({ lastX: 30, lastT: 20 })
    expect(s.v).toBeCloseTo(0.96)
  })
})

describe('backDrag', () => {
  it('from the left edge, rightward and as sideways as vertical is a swipe', () => {
    expect(backDrag(10, 12, 12)).toBe('swipe')
    expect(backDrag(10, 5, 5)).toBe('hold') // not far enough yet: kept from scrolling
  })
  it('further in, it has to be twice as sideways', () => {
    expect(backDrag(200, 12, 12)).toBe('no')
    expect(backDrag(200, 24, 12)).toBe('swipe')
    expect(backDrag(200, 4, 4)).toBe('wait')
  })
  it('a drag left or a scroll is let go', () => {
    expect(backDrag(200, -11, 0)).toBe('no')
    expect(backDrag(10, 0, 11)).toBe('no')
    expect(backDrag(10, -5, 0)).toBe('wait')
  })
})

describe('backCommits', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('past a third of the screen, or a flick, goes back', () => {
    vi.stubGlobal('window', { innerWidth: 400 })
    expect(backCommits(150, 0)).toBe(true)
    expect(backCommits(100, 0)).toBe(false)
    expect(backCommits(30, 0.6)).toBe(true)
    expect(backCommits(15, 0.6)).toBe(false) // a flick has to move a little
  })
})

describe('a card', () => {
  it('goes to either side when the drag is clearly sideways; else the card scrolls', () => {
    expect([cardDrag(12, 3), cardDrag(-12, 3), cardDrag(6, 1), cardDrag(3, 3), cardDrag(12, 9), cardDrag(2, 14)]).toEqual(['swipe', 'swipe', 'hold', 'wait', 'no', 'no'])
  })

  it('is off past a third of its width or flicked that way, not when pulled back', () => {
    expect([cardCommits(130, 0, 366), cardCommits(-130, 0, 366), cardCommits(60, 0.8, 366), cardCommits(-60, -0.8, 366)]).toEqual([true, true, true, true])
    expect([cardCommits(60, 0.1, 366), cardCommits(60, -0.8, 366), cardCommits(10, 2, 366)]).toEqual([false, false, false])
  })
})
