// The Tailscale shipped with Nocha, as Nocha reads it (server/tailscale.server.ts) and what Settings →
// Phone may ask of it (server/access.server.ts): the files compose.yml's tailscale service writes.
import fs from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { TS_DIR, bundled, forgetBundled } from '#/server/tailscale.server'
import { accessState, pairLink, setFunnel } from '#/server/access.server'
import { db } from '#/server/db.server'
import { isAllowedHost } from '#/server/request-checks.server'

const put = (file: string, v: unknown) => fs.writeFileSync(path.join(TS_DIR, file), typeof v === 'string' ? v : JSON.stringify(v))

const running = {
  BackendState: 'Running',
  AuthURL: '',
  Self: { DNSName: 'nocha.tail1234.ts.net.', UserID: 42, CapMap: { https: null, funnel: null } },
  User: { '42': { LoginName: 'me@github' } },
}

beforeEach(() => {
  fs.rmSync(TS_DIR, { recursive: true, force: true })
  fs.mkdirSync(TS_DIR, { recursive: true })
  forgetBundled()
  db.exec('DELETE FROM passkeys')
  db.exec("DELETE FROM settings WHERE key = 'tailscale_node'")
})

describe('the shipped Tailscale', () => {
  it('is off with no status, or an old one', () => {
    expect(bundled().state).toBe('off')
    put('status.json', running)
    const old = (Date.now() - 60_000) / 1000
    fs.utimesSync(path.join(TS_DIR, 'status.json'), old, old)
    expect(bundled().state).toBe('off')
  })

  it('waits for a sign-in, with its link', () => {
    put('status.json', { BackendState: 'NeedsLogin', AuthURL: 'https://login.tailscale.com/a/abc', Self: {} })
    expect(bundled()).toMatchObject({ state: 'needs-login', authUrl: 'https://login.tailscale.com/a/abc', dnsName: null })
  })

  it('reads its name, owner and what the tailnet allows once signed in', () => {
    put('status.json', running)
    expect(bundled()).toMatchObject({ state: 'running', authUrl: null, dnsName: 'nocha.tail1234.ts.net', https: true, funnelAllowed: true, serving: 'off' })
    expect(isAllowedHost('nocha.tail1234.ts.net')).toBe(true)
    expect(isAllowedHost('other.tail1234.ts.net')).toBe(false)
  })

  it('tells serving on the tailnet from Funnel, and a request waiting for the tailnet to allow it', () => {
    put('status.json', { ...running, Self: { ...running.Self, CapMap: { https: null } } })
    put('served.json', { TCP: { '443': { HTTPS: true } }, Web: { 'nocha.tail1234.ts.net:443': { Handlers: { '/': { Proxy: 'http://nocha:8787' } } } } })
    put('serve', 'funnel 123\n')
    put('applied', 'tailnet 1\n')
    put('serve.log', 'Funnel is not enabled on your tailnet.\nTo enable, visit:\n\n         https://login.tailscale.com/f/funnel?node=nXyz\n')
    expect(bundled()).toMatchObject({ serving: 'tailnet', wanted: 'funnel', funnelAllowed: false, enableUrl: 'https://login.tailscale.com/f/funnel?node=nXyz', error: null })
    put('served.json', {
      Web: { 'nocha.tail1234.ts.net:443': { Handlers: { '/': { Proxy: 'http://nocha:8787' } } } },
      AllowFunnel: { 'nocha.tail1234.ts.net:443': true },
    })
    expect(bundled()).toMatchObject({ serving: 'funnel', enableUrl: null })
  })

  it('says what a failed request said', () => {
    put('status.json', running)
    put('serve', 'tailnet 5\n')
    put('serve.log', 'sending serve config: updating config: netMap is nil\n')
    expect(bundled().error).toMatch(/netMap is nil/)
  })
})

describe('Settings → Phone & devices', () => {
  it('turns Funnel on and off once signed in, before any passkey too (a phone pairs through it)', () => {
    put('status.json', { BackendState: 'NeedsLogin', Self: {} })
    expect(() => setFunnel(true)).toThrow(/isn’t signed in/)
    put('status.json', running)
    setFunnel(true)
    expect(fs.readFileSync(path.join(TS_DIR, 'serve'), 'utf8')).toMatch(/^funnel \d+/)
    setFunnel(false)
    expect(fs.readFileSync(path.join(TS_DIR, 'serve'), 'utf8')).toMatch(/^tailnet \d+/)
  })

  it('puts it on with Funnel once signed in, and leaves a later choice alone', () => {
    put('status.json', running)
    accessState()
    expect(fs.readFileSync(path.join(TS_DIR, 'serve'), 'utf8')).toMatch(/^funnel \d+/)
    setFunnel(false)
    fs.rmSync(path.join(TS_DIR, 'serve'))
    accessState()
    expect(fs.existsSync(path.join(TS_DIR, 'serve'))).toBe(false)
  })

  it('makes pairing links at the tailnet address', () => {
    put('status.json', running)
    forgetBundled()
    expect(pairLink().url).toMatch(/^https:\/\/nocha\.tail1234\.ts\.net\/pair\?code=[\w-]{40,}$/)
  })
})

describe('just signed in', () => {
  it('says at once that Funnel was asked for, so the page keeps looking', () => {
    put('status.json', running)
    expect(accessState().bundled).toMatchObject({ wanted: 'funnel', serving: 'off' })
  })
})

describe('signed in again, as another machine', () => {
  const again = { ...running, Self: { ...running.Self, ID: 'new' } }
  const serve = () => fs.readFileSync(path.join(TS_DIR, 'serve'), 'utf8')

  it('serves it, though an earlier one was already served', () => {
    put('status.json', running)
    accessState()
    fs.rmSync(path.join(TS_DIR, 'serve'))
    put('status.json', again)
    accessState()
    expect(serve()).toMatch(/^funnel \d+/)
  })

  it('keeps the tailnet-only choice, asked for again', () => {
    put('status.json', running)
    accessState()
    put('serve', 'tailnet 1\n')
    put('status.json', again)
    accessState()
    expect(serve()).toMatch(/^tailnet \d{3,}/)
  })
})

describe('a pairing link', () => {
  it('says when only a device on the Tailscale network can open it', () => {
    const web = { 'nocha.tail1234.ts.net:443': { Handlers: { '/': { Proxy: 'http://nocha:8787' } } } }
    put('status.json', running)
    put('served.json', { Web: web })
    expect(pairLink().private).toBe(true)
    put('served.json', { Web: web, AllowFunnel: { 'nocha.tail1234.ts.net:443': true } })
    expect(pairLink().private).toBe(false)
  })
})
