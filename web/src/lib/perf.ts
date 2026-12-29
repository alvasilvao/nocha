// Measures, on the device in use, what feels slow, and sends it to /api/perf (server/perf.server.ts),
// for `node scripts/perf-report.mjs` to sum up. Safari has none of Chrome's event timing, so this
// watches for itself:
// - tap: from lifting the finger (pointerup) to the first paint that changed the page, and until it
//   stopped changing. Only taps on something tappable (a link, a button, a field, anything with a
//   pointer cursor); not kept if nothing changed, if the first change was typing, or if the app left
//   the screen meanwhile (those measured the person or the background, not Nocha). Nor a tap in text
//   being written already: it only moves the cursor, and the next change is a save saying so.
// - nav: from a route change starting to the new page rendered (its data loaded and shown). With it,
//   until its data was here, the server's part of that, and whether it was a kept copy
//   (lib/data-timing.ts); none of these: it showed data it already had. The same for boot.
// - jank: a frame that took over 100 ms, in the 1.5 s after a tap or a route change. Not a gap the
//   app spent off screen (it used to report minutes in the background as one frozen frame).
// - boot: from the page starting to load to the app running.
// - link: every tap on a link to another page, also when nothing came of it (tap, above, drops
//   those): when the browser sent the click and when the app began to move, or neither; and how
//   long the finger was down.
// - mic: a recording starting, each step of it (lib/recorder.ts), to tell what holds the page then.
// - live: a live update (__root.tsx: the server said something changed) from reloading the page's
//   data to it shown.
// Each says the device, how long the page had been open (up) and its build, so slow ones can be told
// apart: a page just loaded after a deploy, an iPad, a Mac.
// It does nothing between interactions (no frame loop running all the time).
import { pagePath } from '#/lib/calendar-link'
import type { AnyRouter } from '@tanstack/react-router'
import { BUILD } from '#/lib/build'
import { bootTiming, dataTiming, startWait, watchData } from '#/lib/data-timing'
import { savedShownAt } from '#/lib/saved-pages'
import { isNarrow, isStandalone } from '#/lib/viewport'

type Entry = {
  kind: 'tap' | 'nav' | 'jank' | 'boot' | 'live' | 'link' | 'mic'
  ms: number
  at: number
  path: string
  what?: string
  doneMs?: number
  click?: number
  nav?: number
  held?: number
  data?: number
  srv?: number
  copy?: boolean
}

/** The kind of device, from its user agent (an iPad's Safari says Macintosh, but has touch). */
export function device() {
  const ua = navigator.userAgent
  if (/iPhone|iPod/.test(ua)) return 'iphone'
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ipad'
  if (/Android/.test(ua)) return 'android'
  if (/Macintosh/.test(ua)) return 'mac'
  if (/Windows/.test(ua)) return 'windows'
  if (/Linux/.test(ua)) return 'linux'
  return 'other'
}

let timeLive: ((t0: number) => void) | null = null
let timeMic: ((what: string, t0: number) => void) | null = null

/** Logs a step of the microphone starting, from `t0` (performance.now()) to now. */
export const measureMic = (what: string, t0: number) => timeMic?.(what, t0)

/**
 * Times a live update: from now to the page showing what `reload` loaded. Logged with the rest
 * (kind live) once startPerfLog runs; otherwise only runs it.
 */
export async function measureLive(reload: () => Promise<unknown>) {
  const t0 = performance.now()
  await reload()
  timeLive?.(t0)
}

const QUIET_MS = 400 // no change for this long: the tap's effect is over
const MAX_MS = 3000 // a tap's changes counted for at most this long
const JANK_MS = 100
const PAUSED_MS = 5000 // a "frame" this long is the page paused (iOS freezing it), not jank
const MAX_WAITING = 100 // timings kept while they can't be sent
const LINK_MS = 3000 // a link tap with no page move by now led nowhere

export function startPerfLog(router: AnyRouter) {
  const queue: (Entry & { app: string; dev: string; up: number; build: string })[] = []
  const app = () =>
    !isNarrow() ? 'wide' : isStandalone() ? 'home-screen' : 'tab'
  const dev = device()
  const wall = (t: number) => Math.round(performance.timeOrigin + t)
  const here = () => pagePath(location.pathname)
  const push = (e: Entry) => {
    queue.push({ ...e, app: app(), dev, up: Math.round(performance.now()), build: BUILD })
    if (queue.length >= 30) flush()
  }
  const flush = () => {
    if (!queue.length) return
    const batch = queue.splice(0)
    fetch('/api/perf', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(batch),
      keepalive: true,
    }).catch(() => {
      // Offline: kept for the next time, up to what one send takes.
      queue.unshift(...batch.slice(0, Math.max(0, MAX_WAITING - queue.length)))
    })
  }

  // Frames after an interaction: any that took too long.
  let watchFramesUntil = 0
  let framesRunning = false
  let lastWhat = ''
  let lastVisibility = 0 // when the page last left or came back on screen
  const watchFrames = () => {
    watchFramesUntil = performance.now() + 1500
    if (framesRunning) return
    framesRunning = true
    let prev = performance.now()
    const frame = (t: number) => {
      const gap = t - prev
      prev = t
      const paused = lastVisibility >= t - gap || gap > PAUSED_MS
      if (gap > JANK_MS && !paused && document.visibilityState === 'visible') push({ kind: 'jank', ms: gap, at: wall(t), path: here(), what: lastWhat })
      if (t < watchFramesUntil) requestAnimationFrame(frame)
      else framesRunning = false
    }
    requestAnimationFrame(frame)
  }

  // Taps.
  type Tap = { t0: number; what: string; path: string; first?: number; last?: number; quiet?: ReturnType<typeof setTimeout>; cap?: ReturnType<typeof setTimeout> }
  let tap: Tap | null = null
  // Stops watching the tap and returns it (null: none).
  const stop = () => {
    const t = tap
    if (!t) return null
    tap = null
    observer.disconnect()
    clearTimeout(t.quiet)
    clearTimeout(t.cap)
    return t
  }
  const finish = () => {
    const t = stop()
    if (t && t.first !== undefined && t.first >= 0)
      push({ kind: 'tap', ms: t.first, doneMs: (t.last ?? t.t0) - t.t0, at: wall(t.t0), path: t.path, what: t.what })
  }
  const observer = new MutationObserver(() => {
    const t = tap
    if (!t) return
    const now = performance.now()
    if (t.first === undefined) {
      t.first = -1 // waiting for the paint
      // A frame callback runs just before the paint; a task queued from it, just after.
      requestAnimationFrame(() => setTimeout(() => t.first === -1 && (t.first = performance.now() - t.t0)))
    }
    t.last = now
    clearTimeout(t.quiet)
    t.quiet = setTimeout(finish, QUIET_MS)
  })
  const tappable = (e: Element | null) => {
    const t = e?.closest('a,button,[role=button],[role=menuitem],[role=option],[role=tab],label,input,textarea,select,[contenteditable]')
    if (t) return t
    for (let el = e, i = 0; el && i < 6; el = el.parentElement, i++) if (getComputedStyle(el).cursor === 'pointer') return el
    return null
  }
  const label = (el: EventTarget | null) => {
    const e = el instanceof Element ? el : null
    const t = tappable(e)
    if (!t) return e?.tagName.toLowerCase() ?? '?'
    const text = t.getAttribute('data-perf') || t.getAttribute('aria-label') || (t instanceof HTMLElement ? t.innerText : '').trim().replace(/\s+/g, ' ')
    return (text || t.getAttribute('href') || t.tagName.toLowerCase()).slice(0, 60)
  }
  // Dropped without a record (what it measured wasn't Nocha).
  const drop = () => void stop()
  // Link taps: what came of each. ms: until the app began to move, else how long it was watched.
  type Link = { t0: number; what: string; path: string; held: number; click?: number; nav?: number; cap: ReturnType<typeof setTimeout> }
  let link: Link | null = null
  let downAt = 0
  let writingIn: Element | null = null // the text that had the cursor before the tap
  const finishLink = () => {
    const l = link
    if (!l) return
    link = null
    clearTimeout(l.cap)
    const { t0, cap: _, ...rest } = l
    push({ kind: 'link', ms: l.nav ?? performance.now() - t0, at: wall(t0), ...rest })
  }
  // The other page a tapped link goes to (null: not one, or it opens outside the app).
  const goesTo = (target: EventTarget | null) => {
    // (A button or tick inside a link is its own thing, not a tap on the link.)
    const a = target instanceof Element ? target.closest('a[href],button,[role=button],[role=checkbox]') : null
    if (!(a instanceof HTMLAnchorElement) || a.target === '_blank' || a.origin !== location.origin) return null
    return pagePath(a.pathname) === here() ? null : a.pathname
  }
  const onDown = (e: PointerEvent) => {
    downAt = e.timeStamp
    const a = document.activeElement
    writingIn = a instanceof HTMLElement && (a.isContentEditable || a.matches('textarea, input:not([type=checkbox], [type=radio], [type=button], [type=submit], [type=file], [type=range])')) ? a : null
  }
  // On window, on the way down: before anything on the page can stop it.
  const onClick = (e: MouseEvent) => {
    if (link && link.click === undefined) link.click = Math.max(0, e.timeStamp - link.t0)
  }
  document.addEventListener('pointerdown', onDown, { capture: true, passive: true })
  window.addEventListener('click', onClick, { capture: true, passive: true })
  // Typing: before the tap changed anything, the change to come is the typing (drop it); after,
  // the tap's own change is over.
  const onKey = () => {
    if (!tap) return
    if (tap.first === undefined || tap.first === -1) drop()
    else finish()
  }
  document.addEventListener('beforeinput', onKey, { capture: true, passive: true })
  document.addEventListener('keydown', onKey, { capture: true, passive: true })
  const onUp = (e: PointerEvent) => {
    finish()
    lastWhat = label(e.target)
    watchFrames()
    finishLink()
    if (goesTo(e.target)) {
      const t0 = e.timeStamp || performance.now()
      link = { t0, what: lastWhat, path: here(), held: Math.max(0, t0 - downAt), cap: setTimeout(finishLink, LINK_MS) }
    }
    const on = tappable(e.target instanceof Element ? e.target : null)
    if (!on || on === writingIn) return
    tap = { t0: e.timeStamp || performance.now(), what: lastWhat, path: here() }
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true })
    tap.cap = setTimeout(finish, MAX_MS)
  }
  document.addEventListener('pointerup', onUp, { capture: true, passive: true })

  // Route changes.
  const requests = watchData()
  let navStart: { t: number; to: string } | null = null
  const offs = [
    router.subscribe('onBeforeNavigate', (e) => {
      // For a link tap, any new address counts: an item opened over the page only changes ?open=.
      if (link && link.nav === undefined && e.hrefChanged) link.nav = performance.now() - link.t0
      const to = pagePath(e.toLocation.pathname)
      if (e.fromLocation ? pagePath(e.fromLocation.pathname) === to : !e.pathChanged) return
      navStart = { t: performance.now(), to }
      watchFrames()
    }),
    router.subscribe('onRendered', (e) => {
      const n = navStart
      if (!n || pagePath(e.toLocation.pathname) !== n.to) return
      navStart = null
      const now = performance.now()
      // Shown from this device's copy, Nocha's answer still on its way (lib/saved-pages.ts): that isn't in the wait.
      const saved = savedShownAt()
      const timing = saved > n.t ? { data: saved - n.t, copy: true } : dataTiming(requests.recent(), n.t, now)
      push({ kind: 'nav', ms: now - n.t, at: wall(n.t), path: n.to, what: e.fromLocation && pagePath(e.fromLocation.pathname), ...timing })
    }),
  ]

  push({ kind: 'boot', ms: startWait + performance.now(), at: wall(-startWait), path: here(), ...bootTiming() })

  // Live updates: to the page shown (a frame callback runs just before the paint; a task queued
  // from it, just after). Frames frozen meanwhile are jank after "live update".
  timeLive = (t0) => {
    if (document.visibilityState !== 'visible') return
    requestAnimationFrame(() =>
      setTimeout(() => push({ kind: 'live', ms: performance.now() - t0, at: wall(t0), path: here() })),
    )
  }

  timeMic = (what, t0) => push({ kind: 'mic', ms: performance.now() - t0, at: wall(t0), path: here(), what })

  const onHide = () => {
    lastVisibility = performance.now()
    if (document.visibilityState !== 'hidden') return
    drop()
    finishLink()
    navStart = null
    flush()
  }
  document.addEventListener('visibilitychange', onHide)
  window.addEventListener('pagehide', flush)
  const timer = setInterval(flush, 30_000)
  return () => {
    finish()
    finishLink()
    flush()
    offs.forEach((off) => off())
    requests.stop()
    clearInterval(timer)
    timeLive = null
    timeMic = null
    document.removeEventListener('pointerup', onUp, { capture: true })
    document.removeEventListener('pointerdown', onDown, { capture: true })
    window.removeEventListener('click', onClick, { capture: true })
    document.removeEventListener('beforeinput', onKey, { capture: true })
    document.removeEventListener('keydown', onKey, { capture: true })
    document.removeEventListener('visibilitychange', onHide)
    window.removeEventListener('pagehide', flush)
  }
}
