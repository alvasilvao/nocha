// Push notifications: the server functions /settings calls (devices, test push) and the one the
// page subscribes with (lib/push.ts). Server side: server/push.server.ts.
import { lateCutoff } from '#/server/late.server'
import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { sessionHash } from '#/server/auth.server'
import { isThisComputer } from '#/server/request-checks.server'
import {
  claimSubscription,
  deleteSubscription,
  listDevices,
  pushConfigured,
  saveSubscription,
  sendTest,
  vapidPublicKey,
} from '#/server/push.server'
import { listNotifications, setNotificationsRead } from '#/server/notifications.server'
import { ymd } from '#/lib/dates'

export const getPushConfig = createServerFn({ method: 'GET' }).handler(async () => ({
  configured: pushConfigured(),
  publicKey: vapidPublicKey(),
  devices: listDevices(),
}))

/** The sign-in of the device asking: null for this computer, '' for one that has none (no notifications). */
const session = () => (isThisComputer(getRequest()) ? null : (sessionHash(getRequest().headers.get('cookie')) ?? ''))

export const savePushSubscription = createServerFn({ method: 'POST' })
  .validator((d: unknown) => d)
  .handler(async ({ data }) => {
    saveSubscription(data, session())
    return { ok: true }
  })

/** This device, with notifications on, opened Nocha: known false when it was removed in the list. */
export const claimPushDevice = createServerFn({ method: 'POST' })
  .validator((d: { endpoint: string }) => ({ endpoint: String(d.endpoint) }))
  .handler(async ({ data }) => ({ known: claimSubscription(data.endpoint, session()) }))

export const removePushDevice = createServerFn({ method: 'POST' })
  .validator((d: { endpoint: string }) => ({ endpoint: String(d.endpoint) }))
  .handler(async ({ data }) => ({ ok: deleteSubscription(data.endpoint) }))

export const sendTestPush = createServerFn({ method: 'POST' })
  .validator((d: { endpoint?: string }) => ({ endpoint: d.endpoint ? String(d.endpoint) : undefined }))
  .handler(async ({ data }) => sendTest(data.endpoint))

// The notifications page: what was sent (server/notifications.server.ts), each unread until read.
export const getNotifications = createServerFn({ method: 'GET' }).handler(async () => ({
  items: listNotifications(),
  today: ymd(new Date()),
}))

/** These notifications (or all: ids 'all') read, or unread again (read: false). `at`: all, sent late: not those since. */
export const markNotificationsRead = createServerFn({ method: 'POST' })
  .validator((d: { ids: number[] | 'all'; read?: boolean; at?: number }) => ({
    ids: d.ids === 'all' ? ('all' as const) : (Array.isArray(d.ids) ? d.ids : []).map(Number).filter(Number.isSafeInteger).slice(0, 500),
    read: d.read !== false,
    before: lateCutoff(d.at),
  }))
  .handler(async ({ data }) => {
    setNotificationsRead(data.ids, data.read, Date.now(), data.before)
    return { ok: true }
  })

// ── Browser ───────────────────────────────────────────────────────────────────────────────────

/**
 * This device's state: `unsupported` (no Web Push here), `install` (an iPhone/iPad in Safari: push
 * needs the Home Screen app), `denied` (blocked in the system's settings), `off`, or `on`.
 */
