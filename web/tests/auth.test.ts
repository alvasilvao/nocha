// Signing in from outside (server/auth.server.ts) and who needs to (request-checks.server.ts): pairing
// codes, a passkey made and used by a software authenticator (real signatures, checked as a phone's
// would be), sessions, and the Funnel and tailnet callers.
import crypto from 'node:crypto'
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  COOKIE,
  forgetTries,
  hasPasskeys,
  listPasskeys,
  listSessions,
  login,
  loginOptions,
  mayTry,
  newPairCode,
  pairCodeValid,
  register,
  registrationOptions,
  removePasskey,
  removeSession,
  sessionHash,
  sessionGood,
  sessionOf,
  siteOf,
  triesKey,
} from '#/server/auth.server'
import { adminPasskey, canManage, grantAdmin, requireAdmin } from '#/server/management.server'
import { bus } from '#/server/bus.server'
import { db } from '#/server/db.server'
import { Route as Events } from '#/routes/api/events'
import { goesToLogin, isOpen, isStatic } from '#/server/request-checks.server'
import { CLIENT_JS, safeNext } from '#/server/auth-pages.server'

// ---- a tiny authenticator: CBOR, a P-256 key, authenticator data ---------------------------------

function cbor(v: unknown): Buffer {
  const head = (major: number, n: number) => {
    if (n < 24) return Buffer.from([(major << 5) | n])
    if (n < 256) return Buffer.from([(major << 5) | 24, n])
    return Buffer.from([(major << 5) | 25, n >> 8, n & 255])
  }
  if (typeof v === 'number') return v >= 0 ? head(0, v) : head(1, -1 - v)
  if (typeof v === 'string') return Buffer.concat([head(3, Buffer.byteLength(v)), Buffer.from(v)])
  if (Buffer.isBuffer(v)) return Buffer.concat([head(2, v.length), v])
  if (v instanceof Map) return Buffer.concat([head(5, v.size), ...[...v].flatMap(([k, x]) => [cbor(k), cbor(x)])])
  throw new Error('cbor: ' + typeof v)
}

const b64u = (b: Buffer) => b.toString('base64url')
const sha = (b: Buffer | string) => crypto.createHash('sha256').update(b).digest()

class Authenticator {
  key = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' })
  id = crypto.randomBytes(16)
  count = 0

  authData(rpId: string, flags: number, attested?: Buffer) {
    const n = Buffer.alloc(4)
    n.writeUInt32BE(this.count)
    return Buffer.concat([sha(rpId), Buffer.from([flags]), n, ...(attested ? [attested] : [])])
  }

  create(rpId: string, origin: string, challenge: string) {
    const jwk = this.key.publicKey.export({ format: 'jwk' })
    const cose = cbor(new Map<number, unknown>([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x!, 'base64url')], [-3, Buffer.from(jwk.y!, 'base64url')]]))
    const len = Buffer.from([this.id.length >> 8, this.id.length & 255])
    const authData = this.authData(rpId, 0x45, Buffer.concat([Buffer.alloc(16), len, this.id, cose])) // UP, UV, AT
    const clientData = Buffer.from(JSON.stringify({ type: 'webauthn.create', challenge, origin, crossOrigin: false }))
    const attestation = cbor(new Map<string, unknown>([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]]))
    return {
      id: b64u(this.id), rawId: b64u(this.id), type: 'public-key' as const, clientExtensionResults: {},
      response: { clientDataJSON: b64u(clientData), attestationObject: b64u(attestation), transports: ['internal' as const] },
    }
  }

  get(rpId: string, origin: string, challenge: string, { uv = true } = {}) {
    this.count++
    const authData = this.authData(rpId, uv ? 0x05 : 0x01)
    const clientData = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge, origin, crossOrigin: false }))
    const signature = crypto.sign('sha256', Buffer.concat([authData, sha(clientData)]), this.key.privateKey)
    return {
      id: b64u(this.id), rawId: b64u(this.id), type: 'public-key' as const, clientExtensionResults: {},
      response: { clientDataJSON: b64u(clientData), authenticatorData: b64u(authData), signature: b64u(signature) },
    }
  }
}

const site = siteOf('nocha.tailnet-example.ts.net')!
const cookie = (t: string) => `other=1; ${COOKIE}=${t}`

beforeEach(() => {
  db.exec('DELETE FROM sessions; DELETE FROM passkeys; DELETE FROM pair_codes')
  forgetTries()
})

describe('passkeys', () => {
  it('only lets the host grant and revoke management for a signed-in passkey', async () => {
    const local = new Request('http://localhost/')
    const { code } = newPairCode()
    const phone = new Authenticator()
    const options = await registrationOptions(site, code)
    const token = await register(site, code, phone.create(site.rpId, site.origin, options.challenge), 'Phone')
    const remote = new Request(site.origin, { headers: { 'x-forwarded-for': '100.64.0.1', cookie: cookie(token) } })
    const id = b64u(phone.id)
    expect(canManage(local)).toBe(true)
    expect(() => requireAdmin(remote)).toThrow('Admin access')
    expect(() => grantAdmin(remote, id, true)).toThrow('host computer')
    expect(() => grantAdmin(local, 'unknown', true)).toThrow('Unknown')
    grantAdmin(local, id, true)
    expect(canManage(remote)).toBe(true)
    expect(() => grantAdmin(remote, id, false)).toThrow('host computer')
    grantAdmin(local, id, false)
    expect(canManage(remote)).toBe(false)
    grantAdmin(local, id, true)
    removePasskey(id)
    expect(adminPasskey(id)).toBe(false)
    expect(canManage(remote)).toBe(false)
  })

  it('adds a device with a pairing code, then signs it in', async () => {
    const { code } = newPairCode()
    expect(pairCodeValid(code)).toBe(true)
    const phone = new Authenticator()
    const o = await registrationOptions(site, code)
    expect(o.rp.id).toBe('nocha.tailnet-example.ts.net')
    expect(o.authenticatorSelection).toMatchObject({ residentKey: 'required', userVerification: 'required' })
    const first = await register(site, code, phone.create(site.rpId, site.origin, o.challenge), '  iPhone  ')
    expect(sessionOf(cookie(first))?.passkeyId).toBe(b64u(phone.id))
    expect(listPasskeys()).toMatchObject([{ id: b64u(phone.id), name: 'iPhone', rpId: site.rpId }])
    // The code is used up.
    expect(pairCodeValid(code)).toBe(false)

    const l = await loginOptions(site)
    const t = await login(site, phone.get(site.rpId, site.origin, l.challenge))
    expect(sessionOf(cookie(t))).toBeTruthy()
  })

  it('refuses a used, expired or made-up code', async () => {
    const now = Date.now()
    const { code } = newPairCode(now - 11 * 60_000)
    expect(pairCodeValid(code)).toBe(false)
    await expect(registrationOptions(site, code)).rejects.toThrow(/expired/)
    await expect(registrationOptions(site, 'made-up')).rejects.toThrow(/expired/)
    await expect(registrationOptions(site, '')).rejects.toThrow(/expired/)
  })

  it('refuses a passkey answer for another challenge, origin or name', async () => {
    const phone = new Authenticator()
    const { code } = newPairCode()
    const o = await registrationOptions(site, code)
    await expect(register(site, code, phone.create(site.rpId, 'https://evil.example', o.challenge), 'x')).rejects.toThrow()
    // A challenge is used once: asked again for a fresh one.
    const o2 = await registrationOptions(site, code)
    await expect(register(site, code, phone.create('evil.example', site.origin, o2.challenge), 'x')).rejects.toThrow()
    const o3 = await registrationOptions(site, code)
    await expect(register(site, code, phone.create(site.rpId, site.origin, 'not-the-challenge'), 'x')).rejects.toThrow()
    expect(hasPasskeys()).toBe(false)
    // Still good: nothing used the code up.
    const o4 = await registrationOptions(site, code)
    await register(site, code, phone.create(site.rpId, site.origin, o4.challenge), 'x')
    expect(hasPasskeys()).toBe(true)
    expect(o3.challenge).not.toBe(o4.challenge)
  })

  it('refuses signing in without user verification, with another key, or a replayed answer', async () => {
    const phone = new Authenticator()
    const { code } = newPairCode()
    const o = await registrationOptions(site, code)
    await register(site, code, phone.create(site.rpId, site.origin, o.challenge), 'iPhone')

    const l1 = await loginOptions(site)
    await expect(login(site, phone.get(site.rpId, site.origin, l1.challenge, { uv: false }))).rejects.toThrow()

    // Same credential id, another key: the signature doesn't check.
    const thief = new Authenticator()
    thief.id = phone.id
    const l2 = await loginOptions(site)
    await expect(login(site, thief.get(site.rpId, site.origin, l2.challenge))).rejects.toThrow()

    const l3 = await loginOptions(site)
    const answer = phone.get(site.rpId, site.origin, l3.challenge)
    await login(site, answer)
    await expect(login(site, answer)).rejects.toThrow() // its challenge is used up

    // A passkey made at another name isn't Nocha's here.
    const elsewhere = siteOf('other.tailnet-example.ts.net')!
    const l4 = await loginOptions(elsewhere)
    await expect(login(elsewhere, phone.get(elsewhere.rpId, elsewhere.origin, l4.challenge))).rejects.toThrow(/isn’t one of Nocha’s/)
  })

  it('ends every session of a removed passkey', async () => {
    const phone = new Authenticator()
    const { code } = newPairCode()
    const o = await registrationOptions(site, code)
    const t = await register(site, code, phone.create(site.rpId, site.origin, o.challenge), 'iPhone')
    expect(removePasskey(b64u(phone.id))).toBe(true)
    expect(sessionOf(cookie(t))).toBeNull()
    expect(hasPasskeys()).toBe(false)
  })

  it('lists each device sharing a synced passkey, and signs out one or all', async () => {
    const key = new Authenticator()
    const first = newPairCode()
    const o = await registrationOptions(site, first.code)
    const mac = await register(site, first.code, key.create(site.rpId, site.origin, o.challenge), 'Mac')
    // The iPhone has the Mac's passkey already: its link signs it in, and is used up.
    const { code } = newPairCode()
    const l = await loginOptions(site)
    const phone = await login(site, key.get(site.rpId, site.origin, l.challenge), 'iPhone', Date.now(), code)
    expect(pairCodeValid(code)).toBe(false)
    expect(listSessions().map((d) => d.name)).toEqual(['Mac', 'iPhone'])
    expect(listPasskeys()).toHaveLength(1)

    expect(removeSession(sessionHash(cookie(phone))!)).toBe(true)
    expect(sessionOf(cookie(phone))).toBeNull()
    expect(sessionOf(cookie(mac))).toBeTruthy()
    removePasskey(b64u(key.id))
    expect(listSessions()).toEqual([])
    const l2 = await loginOptions(site)
    await expect(login(site, key.get(site.rpId, site.origin, l2.challenge))).rejects.toThrow(/isn’t one of Nocha’s/)
  })

  it('keeps a session 90 days from its last use, moving that on at most hourly', async () => {
    const phone = new Authenticator()
    const { code } = newPairCode()
    const o = await registrationOptions(site, code)
    const now = Date.now()
    const t = await register(site, code, phone.create(site.rpId, site.origin, o.challenge), 'iPhone', now)
    expect(sessionOf(cookie(t), now + 60_000)?.refresh).toBe(false)
    // Unused for 91 days: gone.
    expect(sessionOf(cookie(t), now + 91 * 86_400_000)).toBeNull()
    // Used: 90 days from then.
    const l = await loginOptions(site)
    const u = await login(site, phone.get(site.rpId, site.origin, l.challenge), 'iPhone', now)
    expect(sessionOf(cookie(u), now + 2 * 3600_000)?.refresh).toBe(true)
    expect(sessionOf(cookie(u), now + 2 * 3600_000 + 89 * 86_400_000)).toBeTruthy()
    expect(sessionOf(cookie('nonsense'))).toBeNull()
    expect(sessionOf(null)).toBeNull()
  })

  it('makes passkeys only at a domain name', () => {
    expect(siteOf('nocha.tail1.ts.net')).toEqual({ rpId: 'nocha.tail1.ts.net', origin: 'https://nocha.tail1.ts.net' })
    expect(siteOf('nocha.tail1.ts.net:8443')).toEqual({ rpId: 'nocha.tail1.ts.net', origin: 'https://nocha.tail1.ts.net:8443' })
    expect(siteOf('nocha.tail1.ts.net:443')?.origin).toBe('https://nocha.tail1.ts.net')
    expect(siteOf('127.0.0.1:8787')).toBeNull()
    expect(siteOf('localhost:8787')).toBeNull()
  })

  it('limits tries per address and in all', () => {
    const now = Date.now()
    for (let i = 0; i < 30; i++) expect(mayTry('1.2.3.4', now)).toBe(true)
    expect(mayTry('1.2.3.4', now)).toBe(false)
    expect(mayTry('5.6.7.8', now)).toBe(true)
    expect(mayTry('1.2.3.4', now + 61_000)).toBe(true)
  })
})

describe('an IPv6 connection', () => {
  it('counts as one address, whichever of its own it uses', () => {
    expect(triesKey('2001:db8:1:2::1')).toBe(triesKey('2001:0db8:1:2:aaaa:bbbb:cccc:dddd'))
    expect(triesKey('2001:db8::1')).toBe('2001:db8:0:0::/64')
    expect(triesKey('2001:db8:1:3::1')).not.toBe(triesKey('2001:db8:1:2::1'))
    expect(triesKey('1.2.3.4')).toBe('1.2.3.4')
    expect(triesKey('::ffff:1.2.3.4')).toBe('1.2.3.4')
    const now = Date.now()
    for (let i = 0; i < 30; i++) expect(mayTry(`2001:db8:1:2::${i}`, now)).toBe(true)
    expect(mayTry('2001:db8:1:2::ffff', now)).toBe(false)
  })
})

describe('live updates', () => {
  it('end when the device is removed', async () => {
    const phone = new Authenticator()
    const { code } = newPairCode()
    const o = await registrationOptions(site, code)
    const t = await register(site, code, phone.create(site.rpId, site.origin, o.challenge), 'iPhone')
    expect(sessionGood(cookie(t))).toBe(true)
    const { GET } = (Events.options.server as unknown as { handlers: { GET: (c: { request: Request }) => Response } }).handlers
    const open = (headers: Record<string, string>) =>
      GET({ request: new Request('https://nocha.tailnet-example.ts.net/api/events', { headers }) }).body!.getReader()
    const device = open({ cookie: cookie(t), 'x-forwarded-for': '1.2.3.4' })
    const here = open({})
    const text = async (r: typeof device) => new TextDecoder().decode((await r.read()).value)
    expect(await text(device)).toContain('event: build')
    expect(await text(here)).toContain('event: build')
    bus.emit('change', { channel: 'daily' })
    expect(await text(device)).toContain('daily')
    expect(await text(here)).toContain('daily')

    removePasskey(b64u(phone.id))
    expect(sessionGood(cookie(t))).toBe(false)
    bus.emit('change', { channel: 'secret' })
    expect((await device.read()).done).toBe(true)
    expect(await text(here)).toContain('secret') // this computer needs no sign-in
    await here.cancel()
  })
})

describe('who signs in', () => {
  it('opens only the sign-in requests before signing in', () => {
    for (const r of ['GET /login', 'GET /pair', 'GET /manifest.webmanifest', 'GET /api/auth/client.js', 'POST /api/auth/login', 'POST /api/auth/login-options', 'POST /api/auth/register', 'POST /api/auth/register-options', 'POST /api/auth/logout'])
      expect(isOpen(...(r.split(' ') as [string, string])), r).toBe(true)
    for (const p of ['/', '/settings', '/api/pair-code', '/api/post', '/api/file/x', '/api/events', '/_serverFn/abc', '/loginx', '/login/', '/pair/x', '/api/authx', '/share', '/api/capture'])
      for (const m of ['GET', 'POST']) expect(isOpen(m, p), `${m} ${p}`).toBe(false)
  })

  // These had no handler, so the app's page answered, with the notes in it (?side=<note>: its text).
  it('opens nothing that would fall through to the app', () => {
    for (const p of ['/icons/nope', '/brand/nope', '/assets/nope.js', '/favicon.ico', '/sw.js', '/offline-assets.json', '/icons/..%2ftodo']) {
      expect(isStatic(p), p).toBe(true) // a plain 404
      for (const m of ['GET', 'HEAD', 'POST', 'PUT']) expect(isOpen(m, p), `${m} ${p}`).toBe(false)
    }
    for (const p of ['/api/auth/', '/api/auth/x', '/api/auth/a/b']) for (const m of ['GET', 'POST', 'PUT']) expect(isOpen(m, p), `${m} ${p}`).toBe(false)
    for (const p of ['/login', '/pair', '/manifest.webmanifest', '/api/auth/client.js'])
      for (const m of ['HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) expect(isOpen(m, p), `${m} ${p}`).toBe(false)
    for (const m of ['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) expect(isOpen(m, '/api/auth/login'), m).toBe(false)
    expect(isStatic('/todo')).toBe(false)
  })

  it('sends a page, or a file opened by its link, to the sign-in page; anything else is refused', () => {
    const goes = (path: string, headers: Record<string, string>, method = 'GET') => goesToLogin(new Request(`https://nocha.test${path}`, { method, headers }), path)
    const opened = { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' }
    const file = '/api/file/Attachments/Screenshot%202026.png'
    expect(goes('/todo', opened)).toBe(true)
    expect(goes(file, opened)).toBe(true)
    expect(goes(file, { accept: 'text/html,*/*' })).toBe(true) // a browser without Sec-Fetch-*
    expect(goes(file, { 'sec-fetch-mode': 'no-cors', 'sec-fetch-dest': 'image', accept: 'image/*' })).toBe(false)
    expect(goes(file, { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'iframe' })).toBe(false)
    expect(goes(file, opened, 'POST')).toBe(false)
    expect(goes('/api/events', opened)).toBe(false)
    expect(goes('/_serverFn/abc', opened)).toBe(false)
    expect(safeNext(file)).toBe(file)
  })

  it('takes what was kept to read offline off a device on the sign-in page, not on the pairing page', () => {
    const run = (id: string) => {
      const gone: string[] = []
      const caches = { delete: (k: string) => (gone.push(k), Promise.resolve(true)) }
      const element = { addEventListener: () => {}, dataset: {}, textContent: '' }
      const document = { getElementById: (x: string) => (x === id || x === 'error' ? element : null) }
      new Function('window', 'document', 'caches', CLIENT_JS)({ caches, PublicKeyCredential: {} }, document, caches)
      return gone
    }
    const kept = run('login')
    expect(kept).toHaveLength(4)
    // The service worker's own names for them.
    const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8')
    for (const k of kept) expect(sw).toMatch(new RegExp(`const (DATA|PAGES|PICTURES|FILES) = '${k}'`))
    expect(run('pair')).toEqual([])
  })

  it('goes back only to a page of Nocha after signing in', () => {
    expect(safeNext('/channels/daily?x=1')).toBe('/channels/daily?x=1')
    expect(safeNext('//evil.example')).toBe('/')
    expect(safeNext('/\\evil.example')).toBe('/')
    expect(safeNext('https://evil.example')).toBe('/')
    expect(safeNext(null)).toBe('/')
    // As a browser reads them: tabs and line breaks dropped, \\ taken for /.
    for (const p of ['/\t/evil.example', '/\n/evil.example', '/\r\n//evil.example', '/\t\\evil.example', '/.//evil.example', '/x/..//evil.example'])
      expect(safeNext(p), JSON.stringify(p)).toBe('/')
  })
})
