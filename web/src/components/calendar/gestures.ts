// The calendar’s long-press, drag and resize on its days (routes/calendar.{-$view}.{-$date}.tsx).
import { useEffect, useRef, useState } from 'react'
import type { CalItem } from '#/functions/calendar'
import { HOUR_PX, keyOf, SLOT_MIN } from '#/lib/calendar'
import { haptic, hapticOnRelease } from '#/lib/haptics'

/**
 * What's being added (a day, and for one in the hours its start and end, minutes from midnight), or
 * moved (`moving`: the to-do's key, `title` to draw it).
 */
/** A to-do being made or moved; `allDay`: being dragged over the all-day strip. */
export type Draft = { day: string; start?: number; end?: number; moving?: string; title?: string; allDay?: boolean }

const HOLD_MS = 450
const MOVE_PX = 10
export const SNAP = 15

/**
 * The hours of a day, as Google's. On an empty spot: hold a finger (it buzzes), a block of the
 * default length (the menu's "New to-do lasts") shows there; drag to stretch it; lift, and onNew
 * gets it. On a to-do's block: hold, then drag it to another time or day (it keeps its length,
 * snapped to 15 min); lift, and onMove gets where. With a mouse, press and drag (or hold). A finger
 * that moves first is a scroll; a tap on a block still opens it. A to-do's bottom edge (data-resize):
 * hold (mouse: press) and drag to change when it ends. A to-do moves between the all-day strip and
 * the hours too: held in the strip, it takes the default length once in the hours; dragged up
 * out of the hours, it becomes all-day (its time is taken off). Returns the block being made or
 * moved, for the grid to draw. `grid` holds the strip and the hours; `hoursTop` is where the
 * hours begin on screen.
 */
export function useGridGestures(
  grid: React.RefObject<HTMLDivElement | null>,
  opts: {
    length: number
    itemAt: (key: string) => CalItem | undefined
    hoursTop: () => number
    onNew: (d: Draft) => void
    onMove: (item: CalItem, to: Draft) => Promise<unknown>
  },
) {
  const [draft, setDraft] = useState<Draft | null>(null)
  const latest = useRef(opts)
  latest.current = opts

  useEffect(() => {
    const el = grid.current
    if (!el) return
    type Down = { x: number; y: number; day: string; col: HTMLElement; item: CalItem | null; resize: boolean }
    type Made =
      | { mode: 'new'; day: string; anchor: number; start: number; end: number; col: HTMLElement }
      | { mode: 'resize'; item: CalItem; key: string; day: string; start: number; end: number; was: number; col: HTMLElement }
      | { mode: 'move'; item: CalItem; key: string; day: string; start: number; end: number; length: number; grab: number; col: HTMLElement; allDay: boolean }
    let timer: ReturnType<typeof setTimeout> | undefined
    let down: Down | null = null
    let made: Made | null = null
    let swallowClick = false

    const columnAt = (x: number) =>
      [...el.querySelectorAll<HTMLElement>('[data-day]')].find((c) => {
        const r = c.getBoundingClientRect()
        return x >= r.left && x < r.right
      })
    const minuteAt = (col: HTMLElement, y: number) =>
      Math.max(0, Math.min(24 * 60 - 1, ((y - col.getBoundingClientRect().top) / HOUR_PX) * 60))
    const minutesOf = (ms: number) => {
      const d = new Date(ms)
      return d.getHours() * 60 + d.getMinutes()
    }
    const show = (m: Made) =>
      setDraft(
        m.mode === 'move' && m.allDay
          ? { day: m.day, moving: m.key, title: m.item.title, allDay: true }
          : m.mode !== 'new'
            ? { day: m.day, start: m.start, end: m.end, moving: m.key, title: m.item.title }
            : { day: m.day, start: m.start, end: m.end },
      )

    const begin = (y: number) => {
      if (!down) return
      const item = down.item
      if (item?.time != null && down.resize) {
        const start = minutesOf(item.time)
        const end = item.end ? minutesOf(item.end) || 24 * 60 : start + SLOT_MIN
        made = { mode: 'resize', item, key: keyOf(item), day: item.day, start, end, was: end, col: down.col }
      } else if (item?.time != null) {
        const start = minutesOf(item.time)
        const length = item.end ? Math.max(SNAP, Math.round((item.end - item.time) / 60_000)) : SLOT_MIN
        made = { mode: 'move', item, key: keyOf(item), day: item.day, start, end: start + length, length, grab: minuteAt(down.col, y) - start, col: down.col, allDay: false }
      } else if (item) {
        // An all-day one: it lasts the default length once it's in the hours, the finger at its top.
        const length = latest.current.length
        made = { mode: 'move', item, key: keyOf(item), day: item.day, start: 0, end: length, length, grab: 0, col: down.col, allDay: true }
      } else {
        const start = Math.min(24 * 60 - SNAP, Math.floor(minuteAt(down.col, y) / SNAP) * SNAP)
        made = { mode: 'new', day: down.day, anchor: start, start, end: Math.min(24 * 60, start + latest.current.length), col: down.col }
      }
      show(made)
    }
    /** New: the far edge follows (down for a later end, up for an earlier start). Move: the block follows, across days too. */
    const follow = (x: number, y: number) => {
      if (!made) return
      if (made.mode === 'resize') {
        const m = Math.ceil(minuteAt(made.col, y) / SNAP) * SNAP
        made.end = Math.max(made.start + SNAP, Math.min(24 * 60, m))
      } else if (made.mode === 'move') {
        const col = columnAt(x) ?? made.col
        made.col = col
        made.day = col.dataset.day ?? made.day
        made.allDay = y < latest.current.hoursTop()
        const top = Math.round((minuteAt(col, y) - made.grab) / SNAP) * SNAP
        made.start = Math.max(0, Math.min(24 * 60 - made.length, top))
        made.end = made.start + made.length
      } else {
        const m = minuteAt(made.col, y)
        if (m >= made.anchor) {
          made.start = made.anchor
          made.end = Math.min(24 * 60, Math.max(made.anchor + SNAP, Math.ceil(m / SNAP) * SNAP))
        } else {
          made.start = Math.floor(m / SNAP) * SNAP
          made.end = made.anchor + SNAP
        }
      }
      show(made)
    }
    const finish = () => {
      clearTimeout(timer)
      const m = made
      down = null
      made = null
      if (!m) return setDraft(null)
      swallowClick = true
      setTimeout(() => (swallowClick = false), 600)
      if (m.mode === 'new') {
        setDraft(null)
        return latest.current.onNew({ day: m.day, start: m.start, end: m.end })
      }
      if (m.mode === 'resize') {
        if (m.end === m.was) return setDraft(null)
        return void latest.current.onMove(m.item, { day: m.day, start: m.start, end: m.end }).finally(() => setDraft(null))
      }
      const was = m.item
      const wasAllDay = was.time === null
      if (m.day === was.day && (m.allDay ? wasAllDay : !wasAllDay && m.start === minutesOf(was.time!))) return setDraft(null)
      // The block stays where it was dropped until the calendar has the note's new line.
      const to: Draft = m.allDay ? { day: m.day } : { day: m.day, start: m.start, end: wasAllDay || was.end ? m.end : undefined }
      void latest.current.onMove(was, to).finally(() => setDraft(null))
    }
    const cancel = () => {
      clearTimeout(timer)
      down = null
      made = null
      setDraft(null)
    }
    const press = (x: number, y: number, target: EventTarget | null, mouse: boolean) => {
      const t = target instanceof Element ? target : null
      const block = t?.closest<HTMLElement>('[data-move]')
      const item = block ? latest.current.itemAt(block.dataset.move ?? '') ?? null : null
      if (t?.closest('[data-tick]')) return false
      if (!item && t?.closest('a, button')) return false
      // Only a to-do moves from the all-day strip; a hold on its empty space adds one (useHold).
      if (!item && !t?.closest('[data-day]')) return false
      const col = columnAt(x)
      if (!col?.dataset.day) return false
      down = { x, y, day: col.dataset.day, col, item, resize: !!item && !!t?.closest('[data-resize]') }
      timer = setTimeout(() => {
        begin(y)
        if (mouse) return
        haptic()
        if (!navigator.vibrate) hapticOnRelease(x, y)
      }, HOLD_MS)
      return true
    }

    // Touch: hold, then drag. Once the block shows, the finger no longer scrolls the page.
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return cancel()
      press(e.touches[0].clientX, e.touches[0].clientY, e.target, false)
    }
    const onTouchMove = (e: TouchEvent) => {
      const t = e.touches[0]
      if (made) {
        e.preventDefault()
        follow(t.clientX, t.clientY)
      } else if (down && Math.hypot(t.clientX - down.x, t.clientY - down.y) > MOVE_PX) cancel()
    }
    const onTouchEnd = () => (made ? finish() : cancel())
    // No phone menu, link preview or text selection on a long press here.
    const onContextMenu = (e: Event) => {
      if (down || made) e.preventDefault()
    }

    // Mouse: press and drag, or hold. A click on a block (no drag) still opens it.
    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || !press(e.clientX, e.clientY, e.target, true)) return
      e.preventDefault()
      window.addEventListener('mousemove', onMouseMove)
      window.addEventListener('mouseup', onMouseUp, { once: true })
    }
    const onMouseMove = (e: MouseEvent) => {
      if (!down) return
      if (!made && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) {
        clearTimeout(timer)
        begin(down.y)
      }
      if (made) follow(e.clientX, e.clientY)
    }
    const onMouseUp = () => {
      window.removeEventListener('mousemove', onMouseMove)
      if (made) finish()
      else cancel()
    }
    const onClick = (e: MouseEvent) => {
      if (swallowClick) {
        e.preventDefault()
        e.stopPropagation()
      }
    }

    el.addEventListener('touchstart', onTouchStart, { passive: true })
    el.addEventListener('touchmove', onTouchMove, { passive: false })
    el.addEventListener('touchend', onTouchEnd)
    el.addEventListener('touchcancel', cancel)
    el.addEventListener('contextmenu', onContextMenu)
    el.addEventListener('mousedown', onMouseDown)
    el.addEventListener('click', onClick, true)
    return () => {
      clearTimeout(timer)
      el.removeEventListener('touchstart', onTouchStart)
      el.removeEventListener('touchmove', onTouchMove)
      el.removeEventListener('touchend', onTouchEnd)
      el.removeEventListener('touchcancel', cancel)
      el.removeEventListener('contextmenu', onContextMenu)
      el.removeEventListener('mousedown', onMouseDown)
      el.removeEventListener('click', onClick, true)
      window.removeEventListener('mousemove', onMouseMove)
    }
  }, [grid])

  return draft
}

/**
 * Hold (a finger or the mouse) on an element, not on a link in it: `fn` runs, with a buzz, and
 * the click that follows is swallowed. Spread `hold(fn)` on the element.
 */
export function useHold() {
  const state = useRef<{ timer?: ReturnType<typeof setTimeout>; x: number; y: number; fired: boolean }>({ x: 0, y: 0, fired: false })
  return (fn: () => void) => {
    const st = state.current
    const start = (x: number, y: number, target: EventTarget | null, touch: boolean) => {
      if (target instanceof Element && target.closest('a')) return
      clearTimeout(st.timer)
      st.x = x
      st.y = y
      st.fired = false
      st.timer = setTimeout(() => {
        st.fired = true
        if (touch) {
          haptic()
          if (!navigator.vibrate) hapticOnRelease(x, y)
        }
        fn()
      }, HOLD_MS)
    }
    const stop = () => clearTimeout(st.timer)
    const move = (x: number, y: number) => {
      if (Math.hypot(x - st.x, y - st.y) > MOVE_PX) clearTimeout(st.timer)
    }
    return {
      onTouchStart: (e: React.TouchEvent) => start(e.touches[0].clientX, e.touches[0].clientY, e.target, true),
      onTouchMove: (e: React.TouchEvent) => move(e.touches[0].clientX, e.touches[0].clientY),
      onTouchEnd: stop,
      onTouchCancel: stop,
      onMouseDown: (e: React.MouseEvent) => e.button === 0 && start(e.clientX, e.clientY, e.target, false),
      onMouseMove: (e: React.MouseEvent) => move(e.clientX, e.clientY),
      onMouseUp: stop,
      onMouseLeave: stop,
      onContextMenu: (e: React.MouseEvent) => st.fired && e.preventDefault(),
      onClickCapture: (e: React.MouseEvent) => {
        if (!st.fired) return
        st.fired = false
        e.preventDefault()
        e.stopPropagation()
      },
      style: { WebkitTouchCallout: 'none', WebkitUserSelect: 'none', userSelect: 'none' } as React.CSSProperties,
    }
  }
}
