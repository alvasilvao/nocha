// The outbox, request size limits and request checks, and the notes index's watcher and link lookup.
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { db } from '#/server/db.server'
import { TooLarge, readBody } from '#/server/http.server'
import { drainOutbox } from '#/server/messages.server'
import { NOTES_DIR, refresh, resolve } from '#/server/notes.server'
import { isAllowedCaller, isAllowedHost, isCrossSite } from '#/server/request-checks.server'
import { vault } from './helpers'

const OUTBOX = path.join(process.env.NOCHA_HOME!, 'state', 'outbox')
const queue = (name: string, text: string) => {
  fs.mkdirSync(OUTBOX, { recursive: true })
  fs.writeFileSync(path.join(OUTBOX, name), text)
}
const outbox = () => fs.readdirSync(OUTBOX).sort()

describe('outbox', () => {
  it('delivers posts, sets aside bad ones, and never reads a file still being written', () => {
    queue('1-ok.json', JSON.stringify({ channel: 'outbox-test', body: '# Queued' }))
    queue('2-bad.json', JSON.stringify({ channel: 'outbox-test' })) // no body: doesn't fit the format
    queue('3-half.json', '{"channel": "outbox-te')
    queue('.4-writing.tmp', '{"channel"')
    drainOutbox(true)
    expect(outbox()).toEqual(['.4-writing.tmp', '2-bad.failed', '3-half.failed'])
    expect(db.prepare(`SELECT body FROM messages WHERE channel_id = 'outbox-test'`).pluck().all()).toEqual(['# Queued'])
  })

  it('keeps a post queued when Nocha fails on its side, and delivers it later', () => {
    for (const f of outbox()) fs.rmSync(path.join(OUTBOX, f))
    queue('5-later.json', JSON.stringify({ channel: 'outbox-later', body: 'Later' }))
    db.exec(`CREATE TRIGGER no_posts BEFORE INSERT ON messages BEGIN SELECT RAISE(ABORT, 'disk full'); END`)
    try {
      expect(() => drainOutbox(true)).not.toThrow()
      expect(outbox()).toEqual(['5-later.json'])
    } finally {
      db.exec('DROP TRIGGER no_posts')
    }
    drainOutbox(true)
    expect(outbox()).toEqual([])
    expect(db.prepare(`SELECT COUNT(*) FROM messages WHERE channel_id = 'outbox-later'`).pluck().get()).toBe(1)
  })
})

describe('request bodies', () => {
  const chunked = (bytes: number) =>
    new Request('http://x/', {
      method: 'POST',
      body: new ReadableStream({
        start(c) {
          for (let i = 0; i < bytes; i += 1000) c.enqueue(new Uint8Array(Math.min(1000, bytes - i)))
          c.close()
        },
      }),
      // @ts-expect-error Node's fetch needs this for a stream body
      duplex: 'half',
    })

  it('reads a body within the limit', async () => {
    expect((await readBody(chunked(5000), 5000)).length).toBe(5000)
  })

  it('stops a body without Content-Length once it passes the limit', async () => {
    await expect(readBody(chunked(5001), 5000)).rejects.toBeInstanceOf(TooLarge)
  })

  it('refuses a too-large Content-Length before reading', async () => {
    const r = new Request('http://x/', { method: 'POST', body: 'x', headers: { 'content-length': '99999' } })
    await expect(readBody(r, 5000)).rejects.toBeInstanceOf(TooLarge)
  })
})

describe('request checks', () => {
  it.each([
    ['127.0.0.1:8787', true],
    ['localhost:3000', true],
    ['nocha.tailnet-example.ts.net', true],
    ['NOCHA.tailnet-example.ts.net:443', true],
    ['attacker.example:8787', false],
    ['127.0.0.1.attacker.example', false],
    [null, false],
  ])('host %j allowed: %j', (host, ok) => expect(isAllowedHost(host)).toBe(ok))

  const req = (headers: Record<string, string>) => new Request('http://127.0.0.1:8787/api/post', { headers })
  it.each([
    [{}, false], // bin/post, curl
    [{ 'sec-fetch-site': 'same-origin' }, false],
    [{ 'sec-fetch-site': 'none' }, false],
    [{ 'sec-fetch-site': 'cross-site' }, true],
    [{ 'sec-fetch-site': 'same-site' }, true],
    [{ origin: 'https://nocha.tailnet-example.ts.net' }, false],
    [{ origin: 'https://evil.example' }, true],
    [{ origin: 'null' }, true],
  ])('headers %j cross-site: %j', (headers, cross) => expect(isCrossSite(req(headers))).toBe(cross))

  // tailscale_users: through serve (it adds X-Forwarded-For) only listed logins; this machine always.
  const owner = new Set(['me@github'])
  const served = (host: string, login?: string) =>
    new Request('http://127.0.0.1:8787/', {
      headers: { host, 'x-forwarded-for': '100.64.0.7', ...(login ? { 'tailscale-user-login': login } : {}) },
    })
  const here = (host: string) => new Request('http://127.0.0.1:8787/', { headers: { host } })
  it.each([
    [served('nocha.tailnet-example.ts.net', 'me@github'), owner, true],
    [served('nocha.tailnet-example.ts.net:8443', 'ME@GitHub'), owner, true],
    [served('nocha.tailnet-example.ts.net', 'partner@example.com'), owner, false],
    [served('nocha.tailnet-example.ts.net'), owner, false], // a tagged device: no login
    [here('127.0.0.1:8787'), owner, true], // bin/post, a browser here
    [here('localhost:8787'), owner, true],
    // A device on the tailnet saying it's this machine: serve passes its Host on.
    [served('localhost'), owner, false],
    [served('127.0.0.1:8787', 'partner@example.com'), owner, false],
    [new Request('http://127.0.0.1:8787/', { headers: { host: 'localhost', 'tailscale-user-login': 'x@y' } }), owner, false],
    [served('nocha.tailnet-example.ts.net', 'partner@example.com'), new Set<string>(), true], // not set: anyone
  ])('caller %#: %j', (request, users, ok) => expect(isAllowedCaller(request, users)).toBe(ok))
})

describe('notes index', () => {
  it('finds a link target as a scan of every note would, also with shared names', () => {
    vault({
      Plan: '',
      'Work/Plan': '',
      'Work/Q1/Plan': '',
      'A/b/Deep': '',
      'X/Deep': '',
      'Daily/2026-12-13': '',
      'Café': '',
    })
    const all = refresh()
    const scan = new Map(all) // another Map: resolve() scans it instead of using its cache
    for (const t of ['plan', 'Plan', 'work/plan', 'Q1/Plan', 'q1/plan', 'deep', 'b/deep', 'x/deep', '2026-12-13', 'daily/2026-12-13', 'café', 'Plan.md', '/Work/Plan', 'nope', 'lan', 'ork/plan'])
      expect(resolve(t)?.id, t).toBe(resolve(t, scan)?.id)
    expect(resolve('plan')?.id).toBe('Plan')
    expect(resolve('deep')?.id).toBe('X/Deep')
  })

  it('sees a note written behind its back once the watcher reports it', async () => {
    vault({ One: '1' })
    fs.writeFileSync(path.join(NOTES_DIR, 'Two.md'), '2')
    for (let i = 0; i < 40 && !refresh().has('Two'); i++) await new Promise((r) => setTimeout(r, 25))
    expect(refresh().has('Two')).toBe(true)
    expect(resolve('two')?.id).toBe('Two')
  })
})
