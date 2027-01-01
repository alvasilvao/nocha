// A tap in the box along the bottom of a thread or a DM brings up the phone's keyboard, which takes half the screen:
// what's above the box goes to its end, so the message being answered is there to read, not what was at the top.
import { useEffect } from 'react'
import type { RefObject } from 'react'
import { scrollerOf } from '#/hooks/use-near'

/** The keyboard takes about 300 ms to come, and the visible part can change more than once on the way. */
const OPENING_MS = 1000

/** `field`: what's typed in, in the box that scrolls. Only on a tap: the cursor put there by the page moves nothing. */
export function useKeyboardEnd(field: RefObject<HTMLElement | null>, on: boolean) {
  useEffect(() => {
    const el = field.current
    const vv = window.visualViewport
    if (!on || !el || !vv) return
    let before = vv.height
    let timer: ReturnType<typeof setTimeout> | undefined
    let frame = 0
    const stop = () => {
      clearTimeout(timer)
      cancelAnimationFrame(frame)
      vv.removeEventListener('resize', toEnd)
      window.removeEventListener('touchstart', stop, true)
    }
    const toEnd = () => {
      if (vv.height >= before) return
      cancelAnimationFrame(frame)
      // Once the page has been fitted to what's left of the screen (use-keyboard-settle.ts).
      frame = requestAnimationFrame(() => {
        const box = scrollerOf(el)
        box?.scrollTo({ top: box.scrollHeight, behavior: 'instant' })
      })
    }
    const tapped = () => {
      stop()
      before = vv.height
      vv.addEventListener('resize', toEnd)
      // Scrolling by hand meanwhile wins.
      window.addEventListener('touchstart', stop, { capture: true, passive: true })
      timer = setTimeout(stop, OPENING_MS)
    }
    el.addEventListener('click', tapped)
    return () => {
      stop()
      el.removeEventListener('click', tapped)
    }
  }, [field, on])
}
