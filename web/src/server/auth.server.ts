// Signing in on every device but this computer: passkeys. Server only. This computer never needs one
// (request-checks).
//
// - A device is added with a pairing code: one-time, 10 minutes, made only by someone already in (this
//   machine: bin/nocha pair; a signed-in device: Settings → Phone & devices). Its link opens /pair,
//   where the device makes a passkey (Face ID, a fingerprint, the device's PIN).
// - Signing in is that passkey (/login): no passwords, no accounts, no email. Passkeys are discoverable
//   (the device offers them, nothing to type) and need user verification.
// - A passkey isn't one device: iCloud Keychain and Google sync them. So the devices listed are the
//   sessions, each with its name, and one that already has the passkey is added by signing in with it.
// - A session is a random token in a cookie (__Host-, HttpOnly, Secure, SameSite=Lax), kept as its hash
//   in state/nocha.db, 90 days from its last use. Removing a passkey ends its sessions.
// - A passkey belongs to the name it was made at (its RP ID: nocha.tail1234.ts.net), so Nocha's address
//   should stay the same (tailscale.server.ts).
import crypto from 'node:crypto'
import { createRequire } from 'node:module'
import { isIPv6 } from 'node:net'
import type { AuthenticationResponseJSON, AuthenticatorTransport, RegistrationResponseJSON } from '@simplewebauthn/server'
import { db, stmt } from './db.server'

export const COOKIE = '__Host-nocha-session'
const SESSION_MS = 90 * 24 * 3600_000
/** A session's expiry moves on at most this often (a write per request otherwise). */
const TOUCH_MS = 3600_000
const PAIR_MS = 10 * 60_000
const CHALLENGE_MS = 5 * 60_000

/** The passkey library, loaded the first time it's needed. Its certificate code (@peculiar/x509, through
 * tsyringe) needs reflect-metadata loaded before it, and bundled, the two end up in one chunk the wrong
 * way round (Nocha failed to start). So it's loaded first, from node_modules (a dependency, kept in the
 * image), not from the bundle: a name the bundler doesn't follow. */
let webauthn: Promise<typeof import('@simplewebauthn/server')> | null = null
const POLYFILL = 'reflect-metadata'
const lib = () =>
  (webauthn ??= Promise.resolve().then(() => {
    createRequire(import.meta.url)(POLYFILL)
    return import('@simplewebauthn/server')
  }))

const hash = (s: string) => crypto.createHash('sha256').update(s).digest('base64url')
const token = () => crypto.randomBytes(32).toString('base64url')

// ---- the passkeys and devices ---------------------------------------------------------------------

export type Passkey = { id: string; name: string; rpId: string; createdAt: number; lastUsedAt: number | null }

export function listPasskeys(): Passkey[] {
  return stmt(
    'SELECT id, name, rp_id AS rpId, created_at AS createdAt, last_used_at AS lastUsedAt FROM passkeys ORDER BY created_at',
  ).all() as Passkey[]
}

export type SignedIn = { id: string; name: string; passkeyId: string; rpId: string; createdAt: number; lastSeenAt: number }

/** The devices signed in, each by its session (its id: the token's hash, no use to sign in with). */
export function listSessions(now = Date.now()): SignedIn[] {
  return stmt(
    `SELECT s.token_hash AS id, s.name, s.passkey_id AS passkeyId, p.rp_id AS rpId, s.created_at AS createdAt, s.last_seen_at AS lastSeenAt
     FROM sessions s JOIN passkeys p ON p.id = s.passkey_id WHERE s.expires_at >= ? ORDER BY s.created_at, s.rowid`,
  ).all(now) as SignedIn[]
}

/** Signs one device out, its notifications too; its passkey stays good. True if there was one. */
export function removeSession(id: string) {
  return db.transaction(() => {
    stmt('DELETE FROM push_subscriptions WHERE session_hash = ?').run(id)
    return stmt('DELETE FROM sessions WHERE token_hash = ?').run(id).changes > 0
  })()
}

/** Removes a passkey and ends every session made with it. True if there was one. */
export function removePasskey(id: string) {
  return db.transaction(() => {
    // Its notifications too (they'd stop anyway: push.server.ts sends only to devices still signed in).
    stmt('DELETE FROM push_subscriptions WHERE session_hash IN (SELECT token_hash FROM sessions WHERE passkey_id = ?)').run(id)
    stmt('DELETE FROM sessions WHERE passkey_id = ?').run(id)
    return stmt('DELETE FROM passkeys WHERE id = ?').run(id).changes > 0
  })()
}

/** A device's name from its browser: "iPhone", "Mac", … (the person can change it on /pair). */
export function deviceName(userAgent: string | null) {
  const ua = userAgent ?? ''
  for (const [re, name] of [
    [/iPhone/, 'iPhone'],
    [/iPad/, 'iPad'],
    [/Android/, 'Android'],
    [/Macintosh|Mac OS X/, 'Mac'],
    [/Windows/, 'Windows'],
    [/Linux/, 'Linux'],
  ] as const)
    if (re.test(ua)) return name
  return 'A device'
}

const cleanName = (name: string) => name.trim().slice(0, 60) || 'A device'

// ---- pairing codes --------------------------------------------------------------------------------

/** A new one-time code to add a device: its link is https://<host>/pair?code=… */
export function newPairCode(now = Date.now()) {
  const code = token()
  stmt('DELETE FROM pair_codes WHERE expires_at < ? OR used_at IS NOT NULL').run(now)
  stmt('INSERT INTO pair_codes (code_hash, created_at, expires_at) VALUES (?, ?, ?)').run(hash(code), now, now + PAIR_MS)
  return { code, expiresAt: now + PAIR_MS }
}

export function pairCodeValid(code: string, now = Date.now()) {
  if (!code || code.length > 100) return false
  return !!stmt('SELECT 1 FROM pair_codes WHERE code_hash = ? AND used_at IS NULL AND expires_at >= ?').get(hash(code), now)
}

function spendPairCode(code: string, now: number) {
  return stmt('UPDATE pair_codes SET used_at = ? WHERE code_hash = ? AND used_at IS NULL AND expires_at >= ?').run(now, hash(code), now).changes === 1
}

// ---- sessions -------------------------------------------------------------------------------------

/** A new session for this passkey: the token goes in the cookie, its hash in the database. */
function newSession(passkeyId: string, name: string, now: number) {
  const t = token()
  stmt('DELETE FROM sessions WHERE expires_at < ?').run(now)
  stmt('INSERT INTO sessions (token_hash, passkey_id, name, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)').run(
    hash(t), passkeyId, name, now, now, now + SESSION_MS,
  )
  return t
}

export type Session = { passkeyId: string; token: string; refresh: boolean }

/** The session this cookie header names, if it's still good; refresh: the cookie should be sent again (it moved on). */
export function sessionOf(cookieHeader: string | null, now = Date.now()): Session | null {
  const t = cookieValue(cookieHeader, COOKIE)
  if (!t || t.length > 100) return null
  const h = hash(t)
  const row = stmt('SELECT passkey_id AS passkeyId, last_seen_at AS lastSeen, expires_at AS expires FROM sessions WHERE token_hash = ?').get(h) as
    | { passkeyId: string; lastSeen: number; expires: number }
    | undefined
  if (!row || row.expires < now) return null
  if (now - row.lastSeen < TOUCH_MS) return { passkeyId: row.passkeyId, token: t, refresh: false }
  stmt('UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE token_hash = ?').run(now, now + SESSION_MS, h)
  stmt('UPDATE passkeys SET last_used_at = ? WHERE id = ?').run(now, row.passkeyId)
  return { passkeyId: row.passkeyId, token: t, refresh: true }
}

/** Whether the session this cookie names is still good, without counting as a use of it (an open page's
 * live updates: routes/api/events.ts). */
export function sessionGood(cookieHeader: string | null, now = Date.now()) {
  const t = cookieValue(cookieHeader, COOKIE)
  return !!t && t.length <= 100 && !!stmt('SELECT 1 FROM sessions WHERE token_hash = ? AND expires_at >= ?').get(hash(t), now)
}

/** The session this cookie names, as kept (its hash): what a device's notifications are tied to. */
export function sessionHash(cookieHeader: string | null) {
  const s = sessionOf(cookieHeader)
  return s && hash(s.token)
}

/** Ends the session this cookie names. */
export function endSession(cookieHeader: string | null) {
  const t = cookieValue(cookieHeader, COOKIE)
  if (t) stmt('DELETE FROM sessions WHERE token_hash = ?').run(hash(t))
}

function cookieValue(header: string | null, name: string) {
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=')
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim()
  }
  return null
}

export const sessionCookie = (t: string) => `${COOKIE}=${t}; Path=/; Max-Age=${SESSION_MS / 1000}; HttpOnly; Secure; SameSite=Lax`
export const clearCookie = () => `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`

// ---- WebAuthn ceremonies --------------------------------------------------------------------------

/** Challenges given out and not used yet (in memory: a restart only means trying again). */
type Pending = { kind: 'register' | 'login'; rpId: string; expires: number }
const challenges = new Map<string, Pending>()
const MAX_CHALLENGES = 50_000

function remember(challenge: string, p: Pending) {
  const now = Date.now()
  // The oldest first: those over, and, when someone asks over and over, enough to make room, not everyone's.
  for (const [c, x] of challenges) {
    if (x.expires >= now && challenges.size < MAX_CHALLENGES) break
    challenges.delete(c)
  }
  challenges.set(challenge, p)
}

/** One that was given out for this kind and name, still good; used up once looked at. */
function takeChallenge(kind: Pending['kind'], rpId: string) {
  return (challenge: string) => {
    const p = challenges.get(challenge)
    challenges.delete(challenge)
    return !!p && p.kind === kind && p.rpId === rpId && p.expires >= Date.now()
  }
}

/** Where a ceremony happens: the name the browser used (the passkey's RP ID) and its origin. */
export type Site = { rpId: string; origin: string }

/** The site of a request through Nocha's name (the Host check already let it in). */
export function siteOf(host: string): Site | null {
  const h = host.toLowerCase()
  const rpId = h.replace(/:\d+$/, '')
  // A passkey needs a domain name: not an IP address (localhost is a name, but only on this computer).
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(rpId) || /^[\d.]+$/.test(rpId)) return null
  return { rpId, origin: `https://${h.replace(/:443$/, '')}` }
}

export class AuthError extends Error {}

export async function registrationOptions(site: Site, code: string) {
  if (!pairCodeValid(code)) throw new AuthError('This link has expired or was used: make a new one on a device that’s signed in, or with bin/nocha pair')
  const options = await (await lib()).generateRegistrationOptions({
    rpName: 'Nocha',
    rpID: site.rpId,
    // One person: every passkey is the same user, so a device making a second one replaces its first.
    userID: new TextEncoder().encode('nocha-owner'),
    userName: 'Nocha',
    userDisplayName: 'Nocha',
    attestationType: 'none',
    excludeCredentials: (stmt('SELECT id, transports FROM passkeys WHERE rp_id = ?').all(site.rpId) as { id: string; transports: string }[]).map(
      (p) => ({ id: p.id, transports: JSON.parse(p.transports || '[]') as AuthenticatorTransport[] }),
    ),
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  })
  remember(options.challenge, { kind: 'register', rpId: site.rpId, expires: Date.now() + CHALLENGE_MS })
  return options
}

/** A device's new passkey, checked and kept; the code is used up. Returns a session token. */
export async function register(site: Site, code: string, response: RegistrationResponseJSON, name: string, now = Date.now()) {
  if (!pairCodeValid(code, now)) throw new AuthError('This link has expired or was used')
  let v
  try {
    v = await (await lib()).verifyRegistrationResponse({
      response,
      expectedChallenge: takeChallenge('register', site.rpId),
      expectedOrigin: site.origin,
      expectedRPID: site.rpId,
      requireUserVerification: true,
    })
  } catch (e) {
    throw new AuthError(`The passkey wasn’t accepted: ${e instanceof Error ? e.message : String(e)}`)
  }
  if (!v.verified || !v.registrationInfo) throw new AuthError('The passkey wasn’t accepted')
  const c = v.registrationInfo.credential
  const label = cleanName(name)
  return db.transaction(() => {
    if (!spendPairCode(code, now)) throw new AuthError('This link has expired or was used')
    stmt(
      `INSERT INTO passkeys (id, public_key, counter, transports, rp_id, name, created_at, last_used_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET public_key = excluded.public_key, counter = excluded.counter, name = excluded.name`,
    ).run(c.id, Buffer.from(c.publicKey), c.counter, JSON.stringify(c.transports ?? []), site.rpId, label, now, now)
    return newSession(c.id, label, now)
  })()
}

export async function loginOptions(site: Site) {
  const options = await (await lib()).generateAuthenticationOptions({ rpID: site.rpId, userVerification: 'required', allowCredentials: [] })
  remember(options.challenge, { kind: 'login', rpId: site.rpId, expires: Date.now() + CHALLENGE_MS })
  return options
}

/** Signing in with a passkey: checked against the one kept. Returns a session token. `code`: the pairing
 * link of a device that already had the passkey, used up with it. */
export async function login(site: Site, response: AuthenticationResponseJSON, name = '', now = Date.now(), code = '') {
  const row = stmt('SELECT id, public_key AS publicKey, counter, transports FROM passkeys WHERE id = ? AND rp_id = ?').get(
    String(response?.id ?? ''), site.rpId,
  ) as { id: string; publicKey: Buffer; counter: number; transports: string } | undefined
  if (!row) throw new AuthError('This passkey isn’t one of Nocha’s (it may have been removed): add the device again')
  let v
  try {
    v = await (await lib()).verifyAuthenticationResponse({
      response,
      expectedChallenge: takeChallenge('login', site.rpId),
      expectedOrigin: site.origin,
      expectedRPID: site.rpId,
      credential: { id: row.id, publicKey: new Uint8Array(row.publicKey), counter: row.counter, transports: JSON.parse(row.transports || '[]') },
      requireUserVerification: true,
    })
  } catch (e) {
    throw new AuthError(`Signing in didn’t work: ${e instanceof Error ? e.message : String(e)}`)
  }
  if (!v.verified) throw new AuthError('Signing in didn’t work')
  stmt('UPDATE passkeys SET counter = ?, last_used_at = ? WHERE id = ?').run(v.authenticationInfo.newCounter, now, row.id)
  if (code) spendPairCode(code, now)
  return newSession(row.id, cleanName(name), now)
}

// ---- how often someone may try --------------------------------------------------------------------

/**
 * Sign-in requests from one address (X-Forwarded-For: tailscale serve sets it), per minute. No limit for all together: anyone
 * could use it up, and keep me from signing in. It isn't what stops guessing: what's sent is a passkey's or a long random code.
 */
const PER_ADDRESS = 30
const tries = new Map<string, number[]>()

/** Who an address counts as: an IPv6 one, its network (/64), since one connection has all of those. */
export function triesKey(address: string) {
  const v4 = address.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i)
  if (v4) return v4[1]
  if (!isIPv6(address)) return address
  const [head, tail] = address.toLowerCase().split('%')[0].split('::')
  const a = head ? head.split(':') : []
  const b = tail ? tail.split(':') : []
  const groups = tail === undefined ? a : [...a, ...Array<string>(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b]
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':') + '::/64'
}

/** Whether this address may try again now (and counts the try). */
export function mayTry(address: string, now = Date.now()) {
  const since = now - 60_000
  const keep = (k: string) => {
    const t = (tries.get(k) ?? []).filter((x) => x > since)
    tries.set(k, t)
    return t
  }
  if (tries.size > 10_000) tries.clear()
  const mine = keep(triesKey(address))
  if (mine.length >= PER_ADDRESS) return false
  mine.push(now)
  return true
}

export function forgetTries() {
  tries.clear()
}
