// The calendar’s swipe to the period beside, and pinch for more or fewer days (routes/calendar.{-$view}.{-$date}.tsx).
import { useEffect, useRef } from 'react'
import { haptic } from '#/lib/haptics'
import { keepsDrag, SWIPE_EASE, TAB_EDGE_PX, trackSpeed } from '#/lib/swipe'
import { prefersReducedMotion } from '#/lib/viewport'

const PERIOD_COMMIT = 0.25 // of the screen's width, or a flick
/** Let go with the fingers this much further apart (or closer by as much): one view step. */
const PINCH_COMMIT = Math.log(1.2)

/** How a pinch that zoomed left things: the new view comes in from there. */
export type ZoomEntry = { dir: 'in' | 'out'; x: number; y: number }

/** The days follow the fingers, held back a little (much more where there's no view further). */
function pinchLook(r: number, can: boolean) {
  const l = Math.log(r)
  const scale = Math.exp(can ? l * 0.6 : Math.sign(l) * Math.min(Math.abs(l), 0.5) * 0.15)
  const fade = can ? Math.min(1, Math.abs(l) / PINCH_COMMIT) : 0
  return { scale, opacity: 1 - 0.45 * fade }
}

/** The new view after a zoom: on from the old one's motion (growing in, shrinking out) into place. */
export function enterZoom(node: HTMLElement, z: ZoomEntry) {
  for (const a of node.getAnimations()) a.cancel()
  node.style.transform = ''
  node.style.opacity = ''
  node.style.willChange = ''
  if (prefersReducedMotion()) return
  node.style.transformOrigin = `${z.x}px ${z.y}px`
  node.animate([{ transform: `scale(${z.dir === 'in' ? 0.9 : 1.1})`, opacity: 0.35 }, { transform: 'none', opacity: 1 }], {
    duration: 260,
    easing: SWIPE_EASE,
  })
}

/**
 * On the calendar (phone): drag sideways and the days follow the finger, the days before or after
 * coming in beside them (they're loaded and drawn already: [data-strip]); let go past a quarter of
 * the screen, or flick, and they carry on into place and that period opens, with nothing to redraw.
 * 3 and 4 days move by whole days instead: the nearest day, or with a flick the next one that way. A swipe from the very edge is left to the tab swipe, a drag that started on a block
 * being made or moved (the grid prevents its moves) to the grid. Two fingers: pinch out for fewer
 * days, in for more, one step per pinch. On a computer, a trackpad pinch (⌘/Ctrl + scroll) does the
 * same; a two-finger swipe sideways moves the days as a finger does. Touch works at any width
 * (a touchscreen computer too).
 */
export function usePeriodGestures(
  el: React.RefObject<HTMLDivElement | null>,
  opts: {
    step: (dir: 1 | -1) => Promise<unknown>
    /** Moves by `n` days (when byDays is set). */
    shift: (n: number) => Promise<unknown>
    /** Days on screen, when a swipe moves by days rather than whole periods (3 and 4 days). */
    byDays: number | null
    zoom: (dir: 'in' | 'out', focal: string | null) => Promise<unknown> | undefined
    preloadZoom: (focal: string | null) => void
    canZoom: (dir: 'in' | 'out') => boolean
    /** Set as a zoom goes: CalendarPage brings the new view in from it (enterZoom). */
    zoomIn: React.RefObject<ZoomEntry | null>
  },
) {
  const latest = useRef(opts)
  latest.current = opts
  useEffect(() => {
    const node = el.current
    if (!node) return
    type Drag = { x0: number; y0: number; on: boolean; dx: number; lastX: number; lastT: number; v: number }
    let drag: Drag | null = null
    type Pinch = { d0: number; r: number; x: number; y: number; focal: string | null; over: boolean }
    let pinch: Pinch | null = null
    let busy = false
    const reduce = () => prefersReducedMotion()
    const apart = (e: TouchEvent) =>
      Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY)
    // What slides: the days ([data-strip]: the hours views' strips, or the month or agenda with its
    // neighbours), by `translate`, which leaves their own transform (the strip's middle) as it is.
    const strips = () => [...node.querySelectorAll<HTMLElement>('[data-strip]')]
    const slide = (dx: number) => {
      for (const s of strips()) s.style.translate = `${dx}px`
    }
    const settle = (dx: number) => {
      for (const s of strips()) {
        for (const a of s.getAnimations()) a.cancel()
        s.style.translate = ''
        if (dx && !reduce()) s.animate([{ translate: `${dx}px` }, { translate: '0px' }], { duration: 240, easing: SWIPE_EASE })
      }
    }
    // Pinch: the whole of the days scales around the fingers as they move.
    const local = (x: number, y: number) => {
      const r = node.getBoundingClientRect()
      return { x: x - r.left, y: y - r.top }
    }
    /** The day under (x, y): a month's day, or a column of the hours (by x alone, over the headings). */
    const dayAt = (x: number, y: number) => {
      const cells = [...node.querySelectorAll<HTMLElement>('[data-day]')].map((c) => ({ c, r: c.getBoundingClientRect() }))
      const inX = cells.filter(({ r }) => x >= r.left && x < r.right)
      return (inX.find(({ r }) => y >= r.top && y < r.bottom) ?? inX[0])?.c.dataset.day ?? null
    }
    const look = (r: number, x: number, y: number) => {
      const dir = r >= 1 ? 'in' : 'out'
      const { scale, opacity } = pinchLook(r, latest.current.canZoom(dir))
      node.style.transformOrigin = `${x}px ${y}px`
      node.style.transform = `scale(${scale})`
      node.style.opacity = String(opacity)
    }
    const startPinch = (x: number, y: number) => {
      for (const a of node.getAnimations()) a.cancel()
      const at = local(x, y)
      const focal = dayAt(x, y)
      latest.current.preloadZoom(focal)
      node.style.willChange = 'transform, opacity'
      return { x: at.x, y: at.y, focal }
    }
    /** Back as it was, from wherever the fingers left it. */
    const springBack = () => {
      const from = { transform: node.style.transform || 'none', opacity: node.style.opacity || '1' }
      node.style.transform = ''
      node.style.opacity = ''
      node.style.willChange = ''
      if (!reduce() && from.transform !== 'none') node.animate([from, { transform: 'none', opacity: 1 }], { duration: 260, easing: SWIPE_EASE })
    }
    /** Let go (or a trackpad pinch went far enough): zoom if it went far enough that way. */
    const release = async (p: { r: number; x: number; y: number; focal: string | null }) => {
      const dir = p.r >= 1 ? 'in' : 'out'
      if (Math.abs(Math.log(p.r)) < PINCH_COMMIT || !latest.current.canZoom(dir)) return springBack()
      haptic()
      latest.current.zoomIn.current = { dir, x: p.x, y: p.y }
      busy = true
      try {
        await latest.current.zoom(dir, p.focal)
        await new Promise(requestAnimationFrame)
      } catch {}
      busy = false
      // Not taken by the new view (it failed, or nothing changed): back as it was.
      if (latest.current.zoomIn.current) {
        latest.current.zoomIn.current = null
        springBack()
      }
    }

    const onStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        if (drag?.on) settle(drag.dx)
        drag = null
        if (busy) return
        const [a, b] = [e.touches[0], e.touches[1]]
        pinch = { d0: apart(e), r: 1, over: false, ...startPinch((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2) }
        return
      }
      if (pinch) return
      pinch = null
      drag = null
      if (busy || e.touches.length !== 1) return
      const t = e.touches[0]
      if (t.clientX < TAB_EDGE_PX || t.clientX > window.innerWidth - TAB_EDGE_PX) return
      if (keepsDrag(e.target, true)) return
      drag = { x0: t.clientX, y0: t.clientY, on: false, dx: 0, lastX: t.clientX, lastT: e.timeStamp, v: 0 }
    }
    const onMove = (e: TouchEvent) => {
      if (pinch) {
        if (e.touches.length < 2 || !pinch.d0) return
        if (e.cancelable) e.preventDefault()
        pinch.r = apart(e) / pinch.d0
        if (reduce()) return
        look(pinch.r, pinch.x, pinch.y)
        // Far enough to zoom on letting go: a tick where it can.
        const over = Math.abs(Math.log(pinch.r)) >= PINCH_COMMIT && latest.current.canZoom(pinch.r >= 1 ? 'in' : 'out')
        if (over && !pinch.over) haptic()
        pinch.over = over
        return
      }
      const d = drag
      if (!d) return
      // The grid has the finger (a to-do being made, moved or stretched).
      if (e.defaultPrevented && !d.on) {
        drag = null
        return
      }
      const t = e.touches[0]
      const dx = t.clientX - d.x0
      const dy = t.clientY - d.y0
      if (!d.on) {
        const sideways = Math.abs(dx) >= 1.5 * Math.abs(dy)
        if (!sideways && (Math.abs(dy) > 10 || Math.abs(dx) > 10)) {
          drag = null
          return
        }
        // Undecided but sideways: keep iOS from starting a scroll that would take the touch.
        if (e.cancelable && sideways && dx !== 0) e.preventDefault()
        if (Math.abs(dx) < 10 || !sideways) return
        d.on = true
      }
      if (e.cancelable) e.preventDefault()
      trackSpeed(d, t.clientX, e.timeStamp)
      d.dx = dx
      slide(dx)
    }
    const onEnd = async (e: TouchEvent) => {
      if (pinch) {
        // One finger lifted is the end of the pinch; the other is ignored until it lifts too.
        if (pinch.d0 > 0) {
          const p = pinch
          pinch.d0 = 0
          void release(p)
        }
        if (e.touches.length === 0) pinch = null
        return
      }
      const d = drag
      drag = null
      if (!d?.on) return
      await carryOn(d.dx, Math.abs(d.v) > 0.4 && Math.sign(d.v) === Math.sign(d.dx), Math.abs(d.v))
    }
    /** Let go `dx` along: on to the next days or period, or back. `fast`: a flick that way. */
    const carryOn = async (dx: number, fast: boolean, speed: number) => {
      const d = { dx, v: speed }
      const w = window.innerWidth
      const all = strips()
      // The width the days slide in: the hours views' days, without the hours.
      const width = all[0]?.parentElement?.clientWidth ?? w
      const { byDays } = latest.current
      // By days: the nearest day, or with a flick the next whole one that way; at most the days
      // drawn beside these. By periods: past a quarter of the screen, or a flick, the next period.
      let days = 0
      if (byDays) {
        const dayW = width / byDays
        const raw = -d.dx / dayW
        days = fast ? Math.sign(raw) * Math.ceil(Math.abs(raw)) : Math.round(raw)
        days = Math.max(-byDays, Math.min(byDays, days))
        if (!days) return settle(d.dx)
      } else if (!(Math.abs(d.dx) > w * PERIOD_COMMIT || (fast && Math.abs(d.dx) > 20))) return settle(d.dx)
      const dir = d.dx < 0 ? 1 : -1 // left: what comes after; right: before
      busy = true
      try {
        // The days carry on until the new first day is where this one was, then that opens. Its
        // days are the ones already on screen, so nothing changes as it does; CalendarPage puts
        // the strips back then.
        const to = byDays ? (-days * width) / byDays : -dir * width
        const ms = Math.max(140, Math.min(300, Math.abs(to - d.dx) / Math.max(Math.abs(d.v), 1.2)))
        await Promise.all(
          all.map((s) =>
            s.animate([{ translate: `${d.dx}px` }, { translate: `${to}px` }], { duration: reduce() ? 0 : ms, easing: SWIPE_EASE, fill: 'forwards' })
              .finished.catch(() => {}),
          ),
        )
        // Didn't move on (an error): back where it was.
        await (byDays ? latest.current.shift(days) : latest.current.step(dir)).catch(() => settle(to))
      } finally {
        busy = false
      }
    }
    // A trackpad pinch arrives as a scroll with Ctrl held: the days follow it the same way; it
    // zooms once it has gone far enough, and goes back if it stops short.
    let wheel: { r: number; x: number; y: number; focal: string | null; done: boolean; idle: number } | null = null
    // A two-finger swipe sideways on a trackpad: the days follow it as they follow a finger, and
    // when it stops (its glide included) they carry on or go back, as when a finger lets go. A
    // scroll that starts up or down stays the page's until it stops.
    let side: { dx: number; axis: 'x' | 'y'; peak: number; lastT: number; idle: number } | null = null
    const onSideWheel = (e: WheelEvent) => {
      const px = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerWidth : 1
      const ddx = -e.deltaX * px
      if (!side) {
        if (busy || !ddx || Math.abs(e.deltaX) <= Math.abs(e.deltaY) || keepsDrag(e.target, true)) {
          if (!e.deltaY) return
          side = { dx: 0, axis: 'y', peak: 0, lastT: e.timeStamp, idle: 0 }
        } else side = { dx: 0, axis: 'x', peak: 0, lastT: e.timeStamp, idle: 0 }
      }
      const g = side
      clearTimeout(g.idle)
      g.idle = window.setTimeout(() => {
        if (side !== g) return
        side = null
        if (g.axis === 'x' && g.dx) void carryOn(g.dx, g.peak > 0.6 && Math.abs(g.dx) > 20, g.peak)
      }, 140)
      if (g.axis !== 'x') return
      e.preventDefault() // not the browser's Back or Forward
      if (busy) return
      const dt = e.timeStamp - g.lastT
      if (dt > 0 && Math.sign(ddx) === Math.sign(g.dx || ddx)) g.peak = Math.max(g.peak, Math.abs(ddx) / Math.max(dt, 8))
      g.lastT = e.timeStamp
      g.dx += ddx
      slide(g.dx)
    }
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return onSideWheel(e)
      e.preventDefault()
      if (busy) return
      if (!wheel) wheel = { r: 1, done: false, idle: 0, ...startPinch(e.clientX, e.clientY) }
      const w = wheel
      clearTimeout(w.idle)
      w.idle = window.setTimeout(() => {
        if (wheel === w) wheel = null
        if (!w.done) springBack()
      }, 200)
      if (w.done) return
      w.r *= Math.exp(-e.deltaY / 100)
      if (!reduce()) look(w.r, w.x, w.y)
      if (Math.abs(Math.log(w.r)) >= PINCH_COMMIT * 1.4 && latest.current.canZoom(w.r >= 1 ? 'in' : 'out')) {
        w.done = true
        void release(w)
      }
    }

    node.addEventListener('touchstart', onStart, { passive: true })
    node.addEventListener('touchmove', onMove, { passive: false })
    node.addEventListener('touchend', onEnd)
    node.addEventListener('touchcancel', onEnd)
    node.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      node.removeEventListener('touchstart', onStart)
      node.removeEventListener('touchmove', onMove)
      node.removeEventListener('touchend', onEnd)
      node.removeEventListener('touchcancel', onEnd)
      node.removeEventListener('wheel', onWheel)
    }
  }, [el])
}
