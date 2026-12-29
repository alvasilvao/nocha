// Whether Nocha can be reached, as this page sees it: the browser's own idea (navigator.onLine)
// and the service worker's (public/sw.js says when it answers with a kept copy instead of Nocha,
// and when Nocha answers again). Browser only.
import { useEffect, useState } from 'react'
import { iconUrl } from '#/lib/icon-version'

let offline = typeof navigator !== 'undefined' && !navigator.onLine
const watchers = new Set<(v: boolean) => void>()

const reachable = new Set<() => void>()

function set(v: boolean) {
  if (v === offline) return
  offline = v
  for (const w of watchers) w(v)
  if (!v) for (const f of reachable) f()
}

/**
 * Calls back each time Nocha can be reached again (the connection's back, or the worker had
 * answered with kept copies and Nocha answers again): to send what waited (lib/outbox.ts,
 * components/NoteSession.tsx). Returns the unsubscribe.
 */
export function onReachable(f: () => void) {
  reachable.add(f)
  return () => void reachable.delete(f)
}

let started = false
/** Listens for both; also asks the worker to keep this build's files (it may be a new build). */
export function startOfflineWatch() {
  if (started || typeof window === 'undefined') return
  started = true
  window.addEventListener('offline', () => set(true))
  window.addEventListener('online', () => {
    // Even if nothing had noticed it was offline (no copy served yet): what waited goes now.
    if (!offline) for (const f of reachable) f()
    set(false)
  })
  if (!('serviceWorker' in navigator)) return
  navigator.serviceWorker.addEventListener('message', (e: MessageEvent) => {
    if (e.data?.type === 'net' && typeof e.data.offline === 'boolean') set(e.data.offline)
  })
  void navigator.serviceWorker.ready.then((reg) => {
    reg.active?.postMessage({ type: 'status' })
    if (navigator.onLine) reg.active?.postMessage({ type: 'precache' })
    reg.active?.postMessage({ type: 'theme', theme: themeColours(), icon: iconUrl(`/icons/icon-${document.documentElement.dataset.palette ?? 'cobalt'}.svg`) })
  })
}

/**
 * The palette's colours as this page shows them, for the worker's "Opening Nocha" and "Nocha is restarting"
 * pages (public/sw.js, startPage and waitPage), which have no styles of its own to go by.
 */
function themeColours() {
  const probe = document.createElement('div')
  probe.style.cssText =
    'position:absolute;visibility:hidden;color:var(--primary);background:var(--card);border:1px solid var(--border);outline:1px solid var(--muted-foreground)'
  document.body.append(probe)
  const p = getComputedStyle(probe)
  const b = getComputedStyle(document.body)
  const theme = {
    bg: b.backgroundColor,
    fg: b.color,
    accent: p.color,
    line: p.borderTopColor,
    mute: p.outlineColor,
    dark: document.documentElement.dataset.mode === 'dark',
  }
  probe.remove()
  return theme
}

/**
 * True while what's on screen may be a kept copy because Nocha can't be reached: this device
 * offline, or Nocha not answering (restarting, say). deviceOffline() says which.
 */
export function useOffline() {
  const [v, setV] = useState(false) // false on the server and the first render: no hydration mismatch
  useEffect(() => {
    setV(offline)
    watchers.add(setV)
    return () => void watchers.delete(setV)
  }, [])
  return v
}

/** This device has no connection at all (not just Nocha not answering). */
export const deviceOffline = () => typeof navigator !== 'undefined' && !navigator.onLine
