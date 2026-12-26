import { useEffect, useRef } from 'react'
import { hapticOnRelease } from '#/lib/haptics'

/** How long a finger must stay down. Short enough to feel quick, long enough not to catch taps. */
const LONG_PRESS_MS = 300
/** The pressed look shows this soon, so the wait doesn't feel like one. */
const PRESS_FEEDBACK_MS = 80
/** Moving further than this is a scroll, not a press. (A scroll that the browser takes over
 * also ends the press, with pointercancel.) */
const MOVE_TOLERANCE_PX = 10

/**
 * Long-press on touch, right-click with a mouse: calls onLongPress with the link pressed
 * (an <a> inside the element) or null for the element itself, and the element pressed. Replaces the phone's own
 * link menu and preview, and the browser's context menu, on that element.
 *
 * While a finger is down the element gets data-pressing, and the link under it data-pressed,
 * for the pressed look (styles.css). The click that follows a long-press is swallowed, so the
 * link doesn't open too.
 */
/** Where and how: the point pressed, and whether it was a mouse's right-click (else a finger). */
type PressPoint = { x: number; y: number; mouse: boolean }

export function useLongPress<T extends HTMLElement>(
  onLongPress: (link: HTMLAnchorElement | null, target: Element | null, at: PressPoint) => void,
) {
  const ref = useRef<T>(null)
  const callback = useRef(onLongPress)
  callback.current = onLongPress

  useEffect(() => {
    const el = ref.current
    if (!el) return

    let timer: ReturnType<typeof setTimeout> | undefined
    let feedback: ReturnType<typeof setTimeout> | undefined
    let start: { x: number; y: number; link: HTMLAnchorElement | null; target: Element | null } | null = null
    let swallowClickUntil = 0
    let lastTouchAt = 0

    const linkAt = (target: EventTarget | null) => {
      const a = target instanceof Element ? target.closest('a[href]') : null
      return a instanceof HTMLAnchorElement && el.contains(a) ? a : null
    }

    const clearPressed = () => {
      el.removeAttribute('data-pressing')
      el.removeAttribute('data-pressed')
      el.querySelectorAll('[data-pressed]').forEach((n) => n.removeAttribute('data-pressed'))
    }

    const cancel = () => {
      clearTimeout(timer)
      clearTimeout(feedback)
      start = null
      clearPressed()
    }

    const fire = (link: HTMLAnchorElement | null, target: EventTarget | null, at: PressPoint) => {
      swallowClickUntil = Date.now() + 800
      if (!at.mouse) hapticOnRelease(at.x, at.y)
      callback.current(link, target instanceof Element ? target : null, at)
    }

    // Buttons and menus inside the element keep their own behaviour, and so does text being
    // selected ("Select text" in a message's menu marks it data-selecting).
    // An element that is a button itself (a heading that folds) isn't one inside it.
    const isControl = (target: EventTarget | null) => {
      const control = target instanceof Element ? target.closest('button, [role="menu"], [role="menuitem"], input, textarea, [contenteditable="true"], [data-selecting]') : null
      return !!control && !(control === el && el instanceof HTMLButtonElement)
    }

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' || !e.isPrimary || isControl(e.target)) return
      lastTouchAt = Date.now()
      cancel()
      const link = linkAt(e.target)
      start = { x: e.clientX, y: e.clientY, link, target: e.target instanceof Element ? e.target : null }
      // Stops text selection from starting under the finger (styles.css).
      el.setAttribute('data-pressing', '')
      feedback = setTimeout(() => (link ?? el).setAttribute('data-pressed', ''), PRESS_FEEDBACK_MS)
      timer = setTimeout(() => {
        clearTimeout(feedback)
        const pressed = start
        start = null
        // data-pressing stays until the finger lifts, so iOS doesn't start selecting text.
        el.querySelectorAll('[data-pressed]').forEach((n) => n.removeAttribute('data-pressed'))
        el.removeAttribute('data-pressed')
        if (pressed) fire(pressed.link, pressed.target, { x: pressed.x, y: pressed.y, mouse: false })
      }, LONG_PRESS_MS)
    }

    const onPointerMove = (e: PointerEvent) => {
      if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > MOVE_TOLERANCE_PX) cancel()
    }

    const onClick = (e: MouseEvent) => {
      if (Date.now() < swallowClickUntil) {
        e.preventDefault()
        e.stopPropagation()
        swallowClickUntil = 0
      }
    }

    // Android's long-press and the mouse's right-click both arrive as contextmenu. After a
    // touch it's only the phone's menu, which we drop; with a mouse it's the gesture itself.
    const onContextMenu = (e: MouseEvent) => {
      if (isControl(e.target)) return
      e.preventDefault()
      if (Date.now() - lastTouchAt < 1500) return
      fire(linkAt(e.target), e.target, { x: e.clientX, y: e.clientY, mouse: true })
    }

    el.addEventListener('pointerdown', onPointerDown)
    el.addEventListener('pointermove', onPointerMove)
    el.addEventListener('pointerup', cancel)
    el.addEventListener('pointercancel', cancel)
    el.addEventListener('click', onClick, true)
    el.addEventListener('contextmenu', onContextMenu)
    return () => {
      cancel()
      el.removeEventListener('pointerdown', onPointerDown)
      el.removeEventListener('pointermove', onPointerMove)
      el.removeEventListener('pointerup', cancel)
      el.removeEventListener('pointercancel', cancel)
      el.removeEventListener('click', onClick, true)
      el.removeEventListener('contextmenu', onContextMenu)
    }
  }, [])

  return ref
}
