// Reaching Nocha from the phone: the Tailscale shipped with it (tailscale.server.ts), Funnel, and the
// devices with a passkey (auth.server.ts), for Settings → Phone & devices and Welcome. Server only.
import { listPasskeys, newPairCode, removePasskey, sessionOf } from './auth.server'
import type { Passkey } from './auth.server'
import { stmt } from './db.server'
import { isAllowedCaller, pinOwner, pinnedOwner, trustedLogins } from './request-checks.server'
import { bundled, hostFunnel, requestLogin, requestServing } from './tailscale.server'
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
  /** Funnel is on: any device can open the address (and needs a passkey). Else only one on the tailnet can,
   * a pairing link included. */
  anywhere: boolean
  /** The Tailscale login a phone signs in as to get in from the tailnet without a passkey, if one is trusted. */
  tailnetLogin: string | null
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

/** Whether a device that isn't on the tailnet can open the address. */
const anywhere = (b = bundled()) => (b.dnsName ? b.serving === 'funnel' : HOSTS.length > 0 && hostFunnel())

const once = (key: string) => {
  if (stmt('SELECT 1 FROM settings WHERE key = ?').get(key)) return false
  stmt("INSERT OR IGNORE INTO settings (key, value) VALUES (?, '1')").run(key)
  return true
}

/** Signed in: its login is the tailnet's owner from now on, and Nocha goes on the tailnet with Funnel
 * on (once: turned off after, it stays off). Funnel by default: a phone needs nothing installed, and
 * from outside only the sign-in and pairing pages answer without a passkey. However it was signed
 * in: here, Welcome, or bin/nocha phone. */
function settle(b = bundled()) {
  if (b.state !== 'running') return
  pinOwner()
  if (b.wanted === 'off' && once('tailscale_served')) requestServing('funnel')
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

/** Whether this device got in with a passkey (it can sign out), not as this computer or the tailnet. */
export const signedInHere = (request: Request) => !isAllowedCaller(request) && !!sessionOf(request.headers.get('cookie'))

export function accessState(request: Request): Access {
  settle()
  // Read after: just signed in, settle has asked for Funnel, and the page waits for it.
  const b = bundled()
  const owner = pinnedOwner()
  const forwarded = request.headers.has('x-forwarded-for') || request.headers.has('tailscale-funnel-request')
  return {
    bundled: b,
    address: address(b),
    hostTailscale: !b.dnsName && HOSTS.length > 0,
    anywhere: anywhere(b),
    tailnetLogin: [...trustedLogins()][0] ?? null,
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

/** A one-time link that adds a device (10 minutes), and whether it opens without Tailscale. */
export function pairLink() {
  const at = address()
  if (!at) throw new Error('Nocha isn’t on a tailnet yet: connect Tailscale first (Settings → Phone & devices)')
  const { code, expiresAt } = newPairCode()
  return { url: `${at}/pair?code=${code}`, expiresAt, anywhere: anywhere() }
}

/** Removes a device's passkey (its sessions end at once). */
export function forgetDevice(id: string) {
  return removePasskey(id)
}
