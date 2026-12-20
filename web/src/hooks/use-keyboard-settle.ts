// iOS, in the home-screen app: the page scrolls up to make room for the keyboard and, once the
// keyboard is gone, can stay scrolled past its end. A sticky composer at the bottom (a thread's
// reply box, #claude's ask box) then floats where the keyboard's top was, with the page showing
// under it. When the keyboard closes (or the box loses focus), scroll back within the page.
import { useEffect } from 'react'

/** The keyboard is open when the visible part is this much shorter than the window. */
const KEYBOARD_MIN = 120

function settle() {
  requestAnimationFrame(() => {
    const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
    const y = Math.min(window.scrollY, max)
    // A real scroll (1 px away and back) makes iOS lay sticky and fixed boxes out again, even when
    // the page isn't past its end.
    window.scrollTo(window.scrollX, Math.max(0, y - 1))
    window.scrollTo(window.scrollX, y)
  })
}

export function useKeyboardSettle() {
  useEffect(() => {
    const vv = window.visualViewport
    let open = vv ? window.innerHeight - vv.height > KEYBOARD_MIN : false
    const onResize = () => {
      if (!vv) return
      const now = window.innerHeight - vv.height > KEYBOARD_MIN
      if (open && !now) settle()
      open = now
    }
    const onFocusOut = (e: FocusEvent) => {
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) setTimeout(settle, 150)
    }
    vv?.addEventListener('resize', onResize)
    document.addEventListener('focusout', onFocusOut)
    return () => {
      vv?.removeEventListener('resize', onResize)
      document.removeEventListener('focusout', onFocusOut)
    }
  }, [])
}
