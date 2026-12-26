/**
 * A short tap felt in the hand.
 *
 * Android has navigator.vibrate. iOS has no vibration API, but Safari (17.4+) plays the system
 * haptic when an <input type="checkbox" switch> is toggled by a real tap, never by a click from
 * code. So on iOS the haptic can't come at once: hapticOnRelease puts an invisible switch label
 * under the finger, and lifting the finger taps it.
 */

export const canVibrate = () => typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function'

/** Now, where the platform allows it (Android); nothing on iOS. */
export function haptic(ms = 10) {
  if (canVibrate()) navigator.vibrate(ms)
}

/** The area around the finger the switch covers: the finger may drift a little before lifting. */
const SIZE_PX = 88

/**
 * For a gesture whose finger is still down at (x, y), as clientX/Y: buzz now on Android, or on
 * iOS when that finger lifts. The lift's click lands on the switch, not on what is under it.
 */
export function hapticOnRelease(x: number, y: number) {
  if (canVibrate()) return haptic()
  if (typeof document === 'undefined') return

  const label = document.createElement('label')
  label.setAttribute('aria-hidden', 'true')
  Object.assign(label.style, {
    position: 'fixed',
    left: `${x - SIZE_PX / 2}px`,
    top: `${y - SIZE_PX / 2}px`,
    width: `${SIZE_PX}px`,
    height: `${SIZE_PX}px`,
    zIndex: '2147483647',
    touchAction: 'manipulation',
  })
  label.style.setProperty('-webkit-tap-highlight-color', 'transparent')
  label.style.setProperty('-webkit-touch-callout', 'none')
  label.style.setProperty('-webkit-user-select', 'none')

  const input = document.createElement('input')
  input.type = 'checkbox'
  input.setAttribute('switch', '')
  input.tabIndex = -1
  Object.assign(input.style, { position: 'absolute', width: '1px', height: '1px', margin: '0', visibility: 'hidden' })
  // The click is only for the haptic: it goes no further.
  input.addEventListener('click', (e) => e.stopPropagation())
  label.addEventListener('click', (e) => e.stopPropagation())
  label.append(input)
  document.body.append(label)

  let gone = false
  const remove = () => {
    // No window: a test's page that ended before its timers.
    if (gone || typeof window === 'undefined') return
    gone = true
    window.removeEventListener('touchend', onEnd, true)
    window.removeEventListener('touchcancel', onEnd, true)
    label.remove()
  }
  // The click comes just after touchend: leave the switch there long enough to take it.
  const onEnd = () => setTimeout(remove, 400)
  window.addEventListener('touchend', onEnd, true)
  window.addEventListener('touchcancel', onEnd, true)
  setTimeout(remove, 15000)
}
