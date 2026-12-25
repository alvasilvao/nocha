// Work that can wait until nothing is going on. Safari on the iPhone has no requestIdleCallback to ask,
// so quiet is no touch, key or scroll for a while. Browser only.

const QUIET_MS = 1500
const EVENTS = ['pointerdown', 'pointerup', 'keydown', 'scroll'] as const

/** Runs `work` once, after QUIET_MS without input with the page in view. Returns a cancel. */
export function whenQuiet(work: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const stop = () => {
    clearTimeout(timer)
    for (const e of EVENTS) window.removeEventListener(e, wait, { capture: true })
    document.removeEventListener('visibilitychange', wait)
  }
  const wait = () => {
    clearTimeout(timer)
    if (document.visibilityState === 'hidden') return
    timer = setTimeout(() => {
      stop()
      work()
    }, QUIET_MS)
  }
  for (const e of EVENTS) window.addEventListener(e, wait, { capture: true, passive: true })
  document.addEventListener('visibilitychange', wait)
  wait()
  return stop
}
