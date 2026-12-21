// Reaching Nocha from the phone: the Tailscale shipped with it (tailscale.server.ts), Funnel, and the
// devices with a passkey (auth.server.ts), for Settings → Phone and Welcome. Server only.
import { hasPasskeys, listPasskeys, newPairCode, removePasskey, sessionOf } from './auth.server'
import type { Passkey } from './auth.server'
import { stmt } from './db.server'
import { isAllowedCaller, pinOwner, pinnedOwner } from './request-checks.server'
import { bundled, requestLogin, requestServing } from './tailscale.server'
import type { Bundled } from './tailscale.server'

/** nocha.toml's hosts: the computer's own Tailscale serving Nocha (bin/nocha phone), if it does. */
const HOSTS = (process.env.NOCHA_HOSTS ?? '')
  .split(',')
  .map((h) => h.trim().toLowerCase())
  .filter((h) => h.endsWith('.ts.net'))

export type Access = {
  bundled: Bundled
  /** Where the phone opens Nocha: https://…ts.net, or null when it isn't on a tailnet yet. */
  address: string | null
  /** Served by the computer's own Tailscale (bin/nocha phone) rather than the one shipped with Nocha. */
  hostTailscale: boolean
  /** Who the tailnet's owner is for Nocha, and whether the shipped Tailscale is now signed in as someone else. */
  owner: string | null
  ownerChanged: boolean
  passkeys: Passkey[]
  /** How this request got in: this computer, the tailnet, or a passkey (signed in on this device). */
  here: 'computer' | 'tailnet' | 'passkey'
}

/** The address the phone uses: the shipped Tailscale's name, else the computer's own (nocha.toml's hosts). */
export function address(b = bundled()) {
  if (b.dnsName) return `https://${b.dnsName}`
  return HOSTS[0] ? `https://${HOSTS[0]}` : null
}

const once = (key: string) => {
  if (stmt('SELECT 1 FROM settings WHERE key = ?').get(key)) return false
  stmt("INSERT OR IGNORE INTO settings (key, value) VALUES (?, '1')").run(key)
  return true
}

/** Signed in: its login is the tailnet's owner from now on, and Nocha goes on the tailnet (once: a
 * choice made after that stays). However it was signed in: here, Welcome, or bin/nocha phone. */
function settle(b = bundled()) {
  if (b.state !== 'running') return
  pinOwner()
  if (b.wanted === 'off' && once('tailscale_served')) requestServing('tailnet')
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

export function accessState(request: Request): Access {
  const b = bundled()
  settle(b)
  const owner = pinnedOwner()
  const forwarded = request.headers.has('x-forwarded-for') || request.headers.has('tailscale-funnel-request')
  return {
    bundled: b,
    address: address(b),
    hostTailscale: !b.dnsName && HOSTS.length > 0,
    owner,
    ownerChanged: !!owner && !!b.owner && b.owner.toLowerCase() !== owner,
    passkeys: listPasskeys(),
    here: !forwarded ? 'computer' : isAllowedCaller(request) ? 'tailnet' : sessionOf(request.headers.get('cookie')) ? 'passkey' : 'tailnet',
  }
}

/** Sign the shipped Tailscale in: a link to open shows up in bundled().authUrl. */
export function connect() {
  requestLogin()
}

/** Funnel on (anyone can reach the sign-in page; a passkey gets in) or off (the tailnet only). */
export function setFunnel(on: boolean) {
  const b = bundled()
  if (b.state !== 'running') throw new Error('Tailscale isn’t signed in yet')
  if (on && !hasPasskeys()) throw new Error('Add a device first: Funnel opens Nocha to the internet, and a passkey is how you get in')
  requestServing(on ? 'funnel' : 'tailnet')
}

/** Try the last request again (after turning HTTPS or Funnel on for the tailnet). */
export function retryServing() {
  const b = bundled()
  requestServing(b.wanted === 'off' ? 'tailnet' : b.wanted)
}

/** A one-time link that adds a device (10 minutes). */
export function pairLink() {
  const at = address()
  if (!at) throw new Error('Nocha isn’t on a tailnet yet: connect Tailscale first (Settings → Phone)')
  const { code, expiresAt } = newPairCode()
  return { url: `${at}/pair?code=${code}`, expiresAt }
}

/** Removes a device's passkey (its sessions end). The last one gone, Funnel goes off: nobody could sign in. */
export function forgetDevice(id: string) {
  const removed = removePasskey(id)
  if (!hasPasskeys() && bundled().wanted === 'funnel') requestServing('tailnet')
  return removed
}
