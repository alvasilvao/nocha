// iOS shifts the whole page up to make room for the keyboard and, once it's gone, can leave it
// shifted: the header off the top, the ask box or tab bar floating mid-screen with the page showing
// under it. Nocha's page itself never scrolls (its panes do: the shell in styles/default.ts), so any
// shift left with nothing being typed in is wrong: put it back to 0. Once, in the layout, not in the
// boxes: the page can change (a question opens its thread) before the keyboard has gone.
import { useEffect } from 'react'

/** The keyboard takes about 300 ms to go, and iOS can shift the page until it has. */
const SETTLE_MS = [0, 150, 400, 800]

/** Whether a field on screen has the focus (Safari can leave it on one that has been hidden). */
function typing() {
  const el = document.activeElement
  if (!(el instanceof HTMLElement) || !el.getClientRects().length) return false
  return el.isContentEditable || el.matches('input, textarea, select')
}

/**
 * The screen's height with no keyboard: the tallest seen at this width (turned, it's another). Not
 * innerHeight: in the app on an iPhone's Home Screen it shrinks with the keyboard, as the visible part does.
 */
const tallest = new Map<number, number>()
function fullHeight() {
  const height = Math.max(tallest.get(window.innerWidth) ?? 0, window.innerHeight, window.visualViewport?.height ?? 0, document.documentElement.clientHeight)
  tallest.set(window.innerWidth, height)
  return height
}

/**
 * The keyboard covers the home bar's strip, so what sits on it needs no room for that: `data-keyboard` on
 * <html> makes --safe-bottom 0 (styles.css). By the screen's height, not only the focus: a focus with no
 * keyboard on screen (a computer, an iPad's own) keeps the room.
 */
function markKeyboard() {
  const covered = fullHeight() - (window.visualViewport?.height ?? window.innerHeight)
  document.documentElement.toggleAttribute('data-keyboard', typing() && covered > 150)
}

export function useKeyboardSettle() {
  useEffect(() => {
    let timers: ReturnType<typeof setTimeout>[] = []
    const stop = () => timers.forEach(clearTimeout)
    const settle = () => {
      stop()
      timers = SETTLE_MS.map((ms) =>
        setTimeout(() => {
          if (!typing()) window.scrollTo(0, 0)
          // Not at once: a tap on Send that takes the focus must still find the button where it was.
          if (ms >= 400) markKeyboard()
        }, ms),
      )
    }
    const resized = () => {
      markKeyboard()
      settle()
    }
    fullHeight() // before any keyboard
    const vv = window.visualViewport
    vv?.addEventListener('resize', resized)
    document.addEventListener('focusin', settle)
    document.addEventListener('focusout', settle)
    document.addEventListener('visibilitychange', settle)
    return () => {
      stop()
      document.documentElement.removeAttribute('data-keyboard')
      vv?.removeEventListener('resize', resized)
      document.removeEventListener('focusin', settle)
      document.removeEventListener('focusout', settle)
      document.removeEventListener('visibilitychange', settle)
    }
  }, [])
}
