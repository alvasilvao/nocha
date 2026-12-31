// iOS shifts the whole page up to make room for the keyboard and, once it's gone, can leave it
// shifted: the header off the top, the ask box or tab bar floating mid-screen with the page showing
// under it. Nocha's page itself never scrolls (its panes do: the shell in styles/default.ts), so any
// shift left with nothing being typed in is wrong: put it back to 0. Once, in the layout, not in the
// boxes: the page can change (a question opens its thread) before the keyboard has gone.
import { type RefObject, useEffect } from 'react'
import { isNarrow, isStandalone } from '#/lib/viewport'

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
function markKeyboard(shell: HTMLElement | null) {
  const covered = fullHeight() - (window.visualViewport?.height ?? window.innerHeight)
  const open = typing() && covered > 150
  document.documentElement.toggleAttribute('data-keyboard', open)

  // A phone can pan the page as well as shrink the visible area. Keep the pane and
  // a short thread's minimum height in sync so its sticky footer meets the keyboard.
  const vv = window.visualViewport
  if (open && vv && isNarrow() && document.activeElement?.hasAttribute('data-chat-input')) {
    shell?.style.setProperty('--chat-height', `${vv.height}px`)
    shell?.style.setProperty('--chat-top', `${vv.pageTop}px`)
  } else {
    shell?.style.removeProperty('--chat-height')
    shell?.style.removeProperty('--chat-top')
  }
}

/**
 * In the Home Screen app, iOS can also leave the page too short once its in-app browser (a link to another
 * site: use-in-app-links.ts) or the keyboard is gone: 100dvh and innerHeight stay some 130 px less than the
 * screen, with an empty strip under the reply box (WebKit bug 244264). Never while typing: it's short then
 * because of the keyboard.
 */
const tooShort = () => isStandalone() && isNarrow() && !typing() && fullHeight() - window.innerHeight > 20

/**
 * Makes iOS measure the screen again: something as tall as the screen goes and comes back, with nothing
 * painted between. Not a height set by hand: iOS may draw nothing in the strip, and the reply box would be
 * lost in it. What was scrolled goes back to its place, as a box taken away loses it.
 */
function measureAgain(shell: HTMLElement) {
  const scrolled = [shell, ...shell.querySelectorAll<HTMLElement>('*')]
    .filter((el) => el.scrollTop || el.scrollLeft)
    .map((el) => ({ el, top: el.scrollTop, left: el.scrollLeft }))
  const display = shell.style.display
  shell.style.display = 'none'
  void shell.offsetHeight
  shell.style.display = display
  void shell.offsetHeight
  for (const { el, top, left } of scrolled) el.scrollTo({ top, left, behavior: 'instant' })
}

/** Where it doesn't help, it stops, until the app is come back to. */
const MAX_TRIES = 6

export function useKeyboardSettle(shell: RefObject<HTMLElement | null>) {
  useEffect(() => {
    let timers: ReturnType<typeof setTimeout>[] = []
    let tries = 0
    const stop = () => timers.forEach(clearTimeout)
    const settle = () => {
      stop()
      timers = SETTLE_MS.map((ms) =>
        setTimeout(() => {
          if (!typing()) window.scrollTo(0, 0)
          // Not at once: a tap on Send that takes the focus must still find the button where it was.
          if (ms < 400) return
          markKeyboard(shell.current)
          if (!tooShort()) tries = 0
          else if (shell.current && tries++ < MAX_TRIES) measureAgain(shell.current)
        }, ms),
      )
    }
    const resized = () => {
      markKeyboard(shell.current)
      settle()
    }
    const cameBack = () => {
      tries = 0
      settle()
    }
    // iOS may say nothing as its browser closes: the next touch finds it out.
    const touched = () => {
      if (tries < MAX_TRIES && tooShort()) settle()
    }
    fullHeight() // before any keyboard
    const vv = window.visualViewport
    const panned = () => {
      const style = shell.current?.style
      if (vv && style?.getPropertyValue('--chat-height')) style.setProperty('--chat-top', `${vv.pageTop}px`)
    }
    vv?.addEventListener('scroll', panned)
    vv?.addEventListener('resize', resized)
    document.addEventListener('focusin', settle)
    document.addEventListener('focusout', settle)
    document.addEventListener('visibilitychange', cameBack)
    window.addEventListener('focus', cameBack)
    window.addEventListener('pageshow', cameBack)
    document.addEventListener('touchend', touched, { passive: true })
    return () => {
      stop()
      document.documentElement.removeAttribute('data-keyboard')
      vv?.removeEventListener('scroll', panned)
      vv?.removeEventListener('resize', resized)
      document.removeEventListener('focusin', settle)
      document.removeEventListener('focusout', settle)
      document.removeEventListener('visibilitychange', cameBack)
      window.removeEventListener('focus', cameBack)
      window.removeEventListener('pageshow', cameBack)
      document.removeEventListener('touchend', touched)
    }
  }, [shell])
}
