// What the phone's swipes share (hooks/use-edge-swipe-back.ts: back; hooks/use-swipe-to-close.ts:
// closing what's open over a page; hooks/use-tab-swipe.ts: tabs).
// Browser only.
import type { AnyRouter } from '@tanstack/react-router'

/**
 * The calendar's days (data-period-swipe) take a sideways swipe for the period before or after
 * (routes/calendar.{-$view}.{-$date}.tsx); from this close to a side of the screen it's still the tab swipe's.
 */
export const TAB_EDGE_PX = 30

/** The swipes' spring and slide, as the page slides in styles.css. */
export const SWIPE_EASE = 'cubic-bezier(0.32, 0.72, 0, 1)'

/** The path of the page on screen (the last match: a page's own, not its layout's). */
export const shownPath = (router: AnyRouter) => router.state.matches.at(-1)?.pathname ?? router.state.location.pathname

/**
 * The rest of a touch: move and end (or cancel) on the element the finger came down on. iOS sends
 * them to it alone: when a live refresh replaces it mid-swipe, nothing reaches document any more, so
 * a swipe listens on it directly.
 */
export function followTouch(onMove: (e: TouchEvent) => void, onEnd: (e: TouchEvent) => void) {
  let target: EventTarget | null = null
  const move = onMove as EventListener
  const end = onEnd as EventListener
  const unlisten = () => {
    target?.removeEventListener('touchmove', move)
    target?.removeEventListener('touchend', end)
    target?.removeEventListener('touchcancel', end)
    target = null
  }
  const listen = (el: EventTarget | null) => {
    unlisten()
    target = el
    el?.addEventListener('touchmove', move, { passive: false })
    el?.addEventListener('touchend', end)
    el?.addEventListener('touchcancel', end)
  }
  return { listen, unlisten }
}

/** A drag's speed sideways (px/ms, smoothed), updated with each move: tells a flick. */
export type Speed = { lastX: number; lastT: number; v: number }
export function trackSpeed(s: Speed, x: number, t: number) {
  const dt = t - s.lastT
  if (dt > 0) s.v = 0.8 * ((x - s.lastX) / dt) + 0.2 * s.v
  s.lastX = x
  s.lastT = t
}

/**
 * A text field being typed in, or something under the finger that can still scroll left (with
 * `bothWays`, or right): the drag is its own. A field that isn't focused lets the swipe through: in
 * the Journal every post is an editor, so the whole page would refuse it otherwise.
 */
export function keepsDrag(target: EventTarget | null, bothWays = false) {
  return target instanceof Element && (!!target.closest('[data-no-swipe-back]') || ownsSideways(target, bothWays))
}

/** The same, of what takes sideways drags itself (data-no-swipe-back): whether the thing touched in it wants this one. */
export function ownsSideways(target: EventTarget | null, bothWays = false) {
  if (!(target instanceof Element)) return false
  const field = target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')
  if (field && field.contains(document.activeElement)) return true
  for (let el: Element | null = target; el && el !== document.body; el = el.parentElement) {
    if (el.scrollWidth <= el.clientWidth) continue
    if (el.scrollLeft > 0) return true
    if (bothWays && /auto|scroll/.test(getComputedStyle(el).overflowX)) return true
  }
  return false
}

/**
 * Text is selected: a drag is moving the selection (its handles, or the finger that long-pressed the
 * word), not a swipe, from the edge too, where a line's first words are. Asked at each move until the
 * swipe starts, as a long-press selects with the finger already down.
 */
export const selectingText = () => document.getSelection()?.isCollapsed === false

/** Puts page and home panel back as the layout has them, after a swipe. */
export function reset(...els: (HTMLElement | null)[]) {
  for (const el of els) {
    if (!el) continue
    el.removeAttribute('style')
    for (const a of el.getAnimations()) a.cancel()
  }
}

// ── Swiping right, back to what's underneath (use-edge-swipe-back.ts, use-swipe-to-close.ts) ──────

/** From this close to the left edge any rightward drag counts; further in it has to be clearly sideways. */
export const BACK_EDGE_PX = 36
/** How far the finger moves before the drag decides between the swipe and scrolling. */
const LOCK_PX = 10

/**
 * What a rightward drag from `x0`, `dx` and `dy` along so far, is: `no` (the page scrolling, or a
 * drag to the left: let it go), `wait` (undecided), `hold` (undecided but heading right: keep iOS
 * from starting a scroll that would take the touch) or `swipe`. From the edge a rightward drag is a
 * swipe; further in it has to be twice as sideways as it is vertical.
 */
export function backDrag(x0: number, dx: number, dy: number): 'no' | 'wait' | 'hold' | 'swipe' {
  const sideways = x0 <= BACK_EDGE_PX ? dx >= Math.abs(dy) : dx >= 2 * Math.abs(dy)
  if ((Math.abs(dy) > LOCK_PX || dx < -LOCK_PX) && !sideways) return 'no'
  if (dx >= LOCK_PX && sideways) return 'swipe'
  return dx > 0 && sideways ? 'hold' : 'wait'
}

/** Let go `dx` along at speed `v`: past a third of the screen, or flicked, it goes; otherwise it springs back. */
export const backCommits = (dx: number, v: number) => dx > window.innerWidth * 0.35 || (v > 0.5 && dx > 20)

/**
 * What a drag on a card (hooks/use-card-swipe.ts) is, `dx` and `dy` along, as backDrag, to either side: it
 * has to be twice as sideways as it is vertical, as the card scrolls.
 */
export function cardDrag(dx: number, dy: number): 'no' | 'wait' | 'hold' | 'swipe' {
  const sideways = dx !== 0 && Math.abs(dx) >= 2 * Math.abs(dy)
  if (sideways) return Math.abs(dx) >= LOCK_PX ? 'swipe' : 'hold'
  return Math.abs(dy) > LOCK_PX || Math.abs(dx) > LOCK_PX ? 'no' : 'wait'
}

/** Let go of a card: past a third of its width, or flicked the way it was going, it's off; otherwise it springs back. */
export const cardCommits = (dx: number, v: number, width: number) => Math.abs(dx) > width * 0.33 || (Math.abs(dx) > 20 && Math.sign(v) === Math.sign(dx) && Math.abs(v) > 0.5)

/** What's underneath, while the page over it is `dx` along: a little to the left and dimmed, coming in. */
function underLook(dx: number) {
  const f = Math.min(1, dx / window.innerWidth)
  return { transform: `translateX(${-30 * (1 - f)}%)`, filter: `brightness(${0.8 + 0.2 * f})` }
}

/** The page `dx` along, with what's underneath (if shown) to match. */
export function paintBack(page: HTMLElement | null, under: HTMLElement | null, dx: number) {
  if (page) page.style.transform = `translateX(${dx}px)`
  if (under) Object.assign(under.style, underLook(dx))
}

/** The page sliding from `from` to `to`, what's underneath with it; done when the page is. */
export function slideBack(page: HTMLElement | null, under: HTMLElement | null, from: number, to: number) {
  const ms = Math.max(120, Math.min(300, (Math.abs(to - from) / window.innerWidth) * 340))
  const opts = { duration: ms, easing: SWIPE_EASE, fill: 'forwards' as const }
  under?.animate([underLook(from), underLook(to)], opts)
  return page?.animate([{ transform: `translateX(${from}px)` }, { transform: `translateX(${to}px)` }], opts).finished ?? Promise.resolve()
}
