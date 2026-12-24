// Reaching Nocha from the phone: the Tailscale shipped with it (tailscale.server.ts), Funnel, and the
// devices with a passkey (auth.server.ts), for Settings → Phone & devices. Server only.
import { listPasskeys, listSessions, newPairCode, removePasskey, removeSession, sessionHash, sessionOf } from './auth.server'
import type { Passkey, SignedIn } from './auth.server'
import { stmt } from './db.server'
import { postMessage } from './messages.server'
import { isThisComputer } from './request-checks.server'
import { bundled, requestLogin, requestServing } from './tailscale.server'
import type { Bundled } from './tailscale.server'
import { tailscaleStart } from './update.server'
import type { TailscaleStart } from './update.server'

/** nocha.toml's hosts: names of your own for Nocha (the computer's own Tailscale serving it, say). */
const HOSTS = (process.env.NOCHA_HOSTS ?? '')
  .split(',')
  .map((h) => h.trim().toLowerCase())
  .filter((h) => h.endsWith('.ts.net'))

export type Access = {
  bundled: Bundled
  /** Where devices open Nocha: https://…ts.net, or null when it has no address yet. */
  address: string | null
  /** The devices signed in; `here`: the one asking. */
  devices: (SignedIn & { here: boolean })[]
  /** The passkeys that can sign in; synced ones, on several devices. */
  passkeys: Passkey[]
  /** Nocha's folder on its computer, where bin/nocha runs. */
  code: string | null
  /** Starting its Tailscale from the page, when it isn't running. */
  start: TailscaleStart
}

/** The address devices use: the shipped Tailscale's name, else one of your own (nocha.toml's hosts). */
export function address(b = bundled()) {
  if (b.dnsName) return `https://${b.dnsName}`
  return HOSTS[0] ? `https://${HOSTS[0]}` : null
}

/** Signed in as a machine Nocha hasn't served yet (the first time, a sign-in lost and made again, a
 * rename): serve it as last chosen, else with Funnel. Funnel by default: a phone needs nothing
 * installed, and from outside only the sign-in and pairing pages answer without a passkey. Once per
 * machine, so what I choose after stays. However it was signed in: here, or bin/nocha phone. */
function settle(b = bundled()) {
  if (!b.node) return
  const known = stmt("SELECT value FROM settings WHERE key = 'tailscale_node'", true).get() as string | undefined
  if (known === b.node) return
  if (b.wanted === 'off' || b.serving !== b.wanted) requestServing(b.wanted === 'off' ? 'funnel' : b.wanted)
  stmt("INSERT INTO settings (key, value) VALUES ('tailscale_node', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(b.node)
}

/** Looks every 10 s (src/start.ts starts it). */
export function watchAccess() {
  const g = globalThis as { __nochaAccessWatch?: boolean }
  if (g.__nochaAccessWatch) return
  g.__nochaAccessWatch = true
  setInterval(() => {
    try {
      settle()
    } catch (e) {
      console.error('access:', e)
    }
  }, 10_000).unref()
}

/** Whether this device got in with a passkey (it can sign out), not as this computer. */
export const signedInHere = (request: Request) => !isThisComputer(request) && !!sessionOf(request.headers.get('cookie'))

export function accessState(request?: Request): Access {
  settle()
  // Read after: just signed in, settle has asked for Funnel, and the page waits for it.
  const b = bundled()
  const me = request && !isThisComputer(request) ? sessionHash(request.headers.get('cookie')) : null
  return { bundled: b, address: address(b), devices: listSessions().map((d) => ({ ...d, here: d.id === me })), passkeys: listPasskeys(), code: process.env.NOCHA_CODE_ON_HOST || null, start: tailscaleStart() }
}

/** Sign the shipped Tailscale in: a link to open shows up in bundled().authUrl. */
export function connect() {
  requestLogin()
}

/** Funnel on (anyone can reach the sign-in and pairing pages; only a passkey gets further) or off (the
 * tailnet only). On before any device has a passkey is fine, and needed: a phone without Tailscale
 * opens its pairing link through Funnel. */
export function setFunnel(on: boolean) {
  const b = bundled()
  if (b.state !== 'running') throw new Error('Tailscale isn’t signed in yet')
  requestServing(on ? 'funnel' : 'tailnet')
}

/** Try the last request again (after turning HTTPS or Funnel on for the tailnet). */
export function retryServing() {
  const b = bundled()
  requestServing(b.wanted === 'off' ? 'funnel' : b.wanted)
}

/** A one-time link that adds a device (10 minutes); `private`: only one with Tailscale on can open it. */
export function pairLink() {
  const at = address()
  if (!at) throw new Error('Nocha isn’t on a tailnet yet: connect Tailscale first (Settings → Phone & devices)')
  const b = bundled()
  const { code, expiresAt } = newPairCode()
  return { url: `${at}/pair?code=${code}`, expiresAt, private: !!b.dnsName && b.serving !== 'funnel' }
}

/** A device was added, or signed in again: said in #alerts, so the others notify it (one you didn't add shows). Never throws. */
export function sayAdded(name: string) {
  // Its name is what the device sent: plain text, one line.
  const plain = name.replace(/[^\p{L}\p{N} .,'’()-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'A device'
  try {
    postMessage({
      channel: 'alerts',
      channelInfo: { name: 'alerts', icon: '🚨', label: 'Alerts' },
      body: `# 📱 New device: ${plain}\n\nIt signed in and can open Nocha. Not you? Remove it, and its passkey, in [Settings → Phone & devices](/settings/phone).`,
    })
  } catch (e) {
    console.error('new device:', e)
  }
}

/** Signs a device out. */
export const forgetDevice = (id: string) => removeSession(id)
/** Removes a passkey: every device signed in with it is out at once, and it can't sign in again. */
export const forgetPasskey = (id: string) => removePasskey(id)
