// Push notifications, the page's side: the browser helpers that register public/sw.js, subscribe
// this device, keep the app icon's number and clear a channel's notifications. The server
// functions /settings calls are in functions/push.ts; the server side in server/push.server.ts.
//
import { SPACE, spaceFetch } from '#/lib/space'
import { claimPushDevice, removePushDevice, savePushSubscription } from '#/functions/push'
import { aside } from '#/lib/server-fetch'
import { isStandalone } from '#/lib/viewport'

/**
 * This device's state: `unsupported` (no Web Push here), `install` (an iPhone/iPad in Safari: push
 * needs the Home Screen app), `denied` (blocked in the system's settings), `off`, or `on`.
 */
export type PushState = 'unsupported' | 'install' | 'denied' | 'off' | 'on'

const isIos = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

export async function registerWorker() {
  if (!('serviceWorker' in navigator)) return null
  try {
    return await navigator.serviceWorker.register(SPACE ? `/sw.js?space=${SPACE}` : '/sw.js', { scope: '/' })
  } catch (e) {
    console.warn('service worker:', e)
    return null
  }
}

async function currentSubscription() {
  const reg = await navigator.serviceWorker.getRegistration('/')
  return (await reg?.pushManager.getSubscription()) ?? null
}

export async function pushState(): Promise<{ state: PushState; endpoint: string | null }> {
  if (typeof window === 'undefined') return { state: 'unsupported', endpoint: null }
  if (isIos() && !isStandalone()) return { state: 'install', endpoint: null }
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window))
    return { state: 'unsupported', endpoint: null }
  if (Notification.permission === 'denied') return { state: 'denied', endpoint: null }
  const sub = await currentSubscription()
  return { state: sub && Notification.permission === 'granted' ? 'on' : 'off', endpoint: sub?.endpoint ?? null }
}

/** A short name for this device in the list on /settings. */
function deviceLabel() {
  const ua = navigator.userAgent
  const device = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) || isIos() ? 'iPad' : /Android/.test(ua) ? 'Android'
    : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'Device'
  const browser = isIos() ? (isStandalone() ? 'Home Screen app' : 'Safari') : /Firefox\//.test(ua) ? 'Firefox'
    : /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : ''
  return browser ? `${device} · ${browser}` : device
}

const keyBytes = (base64url: string) => {
  const b64 = base64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (base64url.length % 4)) % 4)
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
}

/** Turned on or off: the rows and pages showing it look again. */
const changed = () => window.dispatchEvent(new Event('nocha:push'))

/** Turn notifications on for this device. Call from a tap: iOS asks for permission only then. */
export async function turnOn(publicKey: string) {
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') throw new Error(permission === 'denied' ? 'Notifications are blocked for Nocha' : 'Not allowed')
  const reg = (await registerWorker()) ?? (await navigator.serviceWorker.ready)
  await navigator.serviceWorker.ready
  let sub = await reg.pushManager.getSubscription()
  // Subscribed under other keys (Nocha's keys changed): start again.
  const key = sub?.options.applicationServerKey
  if (sub && key && btoa(String.fromCharCode(...new Uint8Array(key))) !== btoa(String.fromCharCode(...keyBytes(publicKey)))) {
    await sub.unsubscribe()
    sub = null
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) })
  await savePushSubscription({ data: { ...sub.toJSON(), label: deviceLabel() } })
  changed()
  return sub.endpoint
}

/** On opening Nocha: this device's notifications go with the sign-in it has now; removed in the list on
 * another device, they're off here too. */
export async function syncPush() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return
  try {
    const sub = await currentSubscription()
    if (!sub) return
    if ((await claimPushDevice({ data: { endpoint: sub.endpoint }, fetch: aside })).known) return
    await sub.unsubscribe()
    changed()
  } catch {} // offline: next time
}

export async function turnOff() {
  const sub = await currentSubscription()
  if (!sub) return
  await removePushDevice({ data: { endpoint: sub.endpoint } })
  await sub.unsubscribe()
  changed()
}

/** The number on the app icon (Home Screen app, installed desktop apps). */
export function setBadge(n: number) {
  const nav = navigator as Navigator & { setAppBadge?: (n: number) => Promise<void>; clearAppBadge?: () => Promise<void> }
  if (!nav.setAppBadge) return
  void (n > 0 ? nav.setAppBadge(n) : nav.clearAppBadge?.())?.catch(() => {})
}

/** Takes this channel's notifications off this device (when the channel is opened). */
export async function clearNotifications(tag: string) {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return
  try {
    const reg = await navigator.serviceWorker.getRegistration('/')
    for (const n of (await reg?.getNotifications({ tag })) ?? []) n.close()
  } catch {}
}

/**
 * The app started at a notification's address: that one is read. An iPhone opens a tapped notification
 * itself, without telling the worker (server/push.server.ts, declarative). Not on a reload.
 */
export function readStartedAt() {
  const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
  if (nav?.type !== 'navigate') return
  // Its address as it was asked for: the router may have written it another way since.
  const u = new URL(nav.name, location.origin)
  if (u.pathname === '/') return
  void spaceFetch('/api/notifications', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ opened: u.pathname + u.search }),
  }).catch(() => {})
}

// A tapped notification's link, saved by public/sw.js before it opens the app (an iPhone can drop
// the message it sends, or open the app at / instead of the link).
const PENDING_CACHE = SPACE ? `nocha-pending-open-${SPACE}` : 'nocha-pending-open'
const PENDING_KEY = '/__pending-open'
/** Older than this, a saved link is stale (a tap already handled without clearing it). */
const PENDING_MAX_MS = 2 * 60_000

/**
 * The link of a notification just tapped, if there is one, as a path (/messages/21), and clears it. Only
 * one caller gets it, however many ask at once (start, back into view, the worker's message).
 */
export async function takePendingOpen(): Promise<string | null> {
  if (typeof caches === 'undefined') return null
  try {
    const cache = await caches.open(PENDING_CACHE)
    const res = await cache.match(PENDING_KEY)
    if (!res) return null
    const { url, at } = (await res.json()) as { url?: string; at?: number }
    if (!(await cache.delete(PENDING_KEY))) return null // another caller took it
    if (typeof url !== 'string' || typeof at !== 'number' || Date.now() - at > PENDING_MAX_MS) return null
    const u = new URL(url, location.origin)
    return u.origin === location.origin ? u.pathname + u.search + u.hash : null
  } catch {
    return null
  }
}
