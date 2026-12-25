import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { dataTiming } from '#/lib/data-timing'
import { timed } from '#/server/compress.server'
import { checkPerf, recordPerf } from '#/server/perf.server'

const now = Date.now()

describe('perf timings', () => {
  it('keeps well-formed entries and drops the rest', () => {
    const out = checkPerf([
      { kind: 'tap', ms: 41.6, at: now, path: '/todo', what: 'Done', doneMs: 300, app: 'home-screen' },
      { kind: 'nav', ms: 120, at: now, path: '/channels/daily' },
      { kind: 'evil', ms: 1, at: now, path: '/' },
      { kind: 'tap', ms: -5, at: now, path: '/' },
      { kind: 'tap', ms: 5, at: 12, path: '/' },
      { kind: 'tap', ms: 5, at: now + 10 * 86_400_000, path: '/' },
      null,
      'x',
    ])
    expect(out).toEqual([
      { kind: 'tap', ms: 42, at: now, path: '/todo', what: 'Done', doneMs: 300, app: 'home-screen' },
      { kind: 'nav', ms: 120, at: now, path: '/channels/daily' },
    ])
  })

  it('keeps live updates, the device, how long the page was open and its build', () => {
    expect(checkPerf([{ kind: 'live', ms: 80, at: now, path: '/channels/daily', dev: 'ipad', up: 125_000.4, build: 'mxte5j6a' }])).toEqual([
      { kind: 'live', ms: 80, at: now, path: '/channels/daily', dev: 'ipad', up: 125_000, build: 'mxte5j6a' },
    ])
    expect(checkPerf([{ kind: 'tap', ms: 1, at: now, path: '/', dev: 'Evil UA', up: -1, build: '../x' }])).toEqual([
      { kind: 'tap', ms: 1, at: now, path: '/' },
    ])
  })

  it('keeps a link tap, with or without its click and page', () => {
    const tap = { kind: 'link', ms: 3000, at: now, path: '/', what: '🗞 Stockholm', held: 90 }
    expect(checkPerf([tap, { ...tap, click: 4, nav: 6.4 }])).toEqual([tap, { ...tap, click: 4, nav: 6 }])
  })

  it('keeps where the wait for a page went', () => {
    const nav = { kind: 'nav', ms: 300, at: now, path: '/todo' }
    expect(checkPerf([{ ...nav, data: 210.4, srv: 12.2, copy: false }, { ...nav, data: 'x', srv: -1, copy: 'yes' }])).toEqual([{ ...nav, data: 210, srv: 12, copy: false }, nav])
  })

  it('splits the wait: until the last answer for this page, and the server’s longest', () => {
    const nocha = (duration: number) => [{ name: 'nocha', duration }]
    const all = [
      { responseEnd: 90, serverTiming: nocha(500) }, // before this page
      { responseEnd: 150, serverTiming: nocha(20) },
      { responseEnd: 240, serverTiming: nocha(8) },
      { responseEnd: 400, serverTiming: nocha(500) }, // after it showed
    ]
    expect(dataTiming(all, 100, 300)).toEqual({ data: 140, srv: 20, copy: false })
    expect(dataTiming([{ responseEnd: 150, serverTiming: [{ name: 'copy', duration: 0 }] }], 100, 300)).toEqual({ data: 50, copy: true })
    expect(dataTiming(all, 500, 600)).toEqual({})
  })

  it('says how long the server took on pages and data, not on the rest', async () => {
    const res = timed(new Response('{}', { status: 201, headers: { 'content-type': 'application/json', 'x-a': 'b' } }), 12.34)
    expect([res.status, res.headers.get('server-timing'), res.headers.get('x-a'), await res.text()]).toEqual([201, 'nocha;dur=12.3', 'b', '{}'])
    expect(timed(new Response('x', { headers: { 'content-type': 'text/event-stream' } }), 5).headers.has('server-timing')).toBe(false)
  })

  it('refuses a body that is not a list, and cuts long text', () => {
    expect(() => checkPerf({ kind: 'tap' })).toThrow()
    const [e] = checkPerf([{ kind: 'tap', ms: 1, at: now, path: '/' + 'p'.repeat(500), what: 'w'.repeat(500) }])
    expect(e.path.length).toBe(200)
    expect(e.what?.length).toBe(80)
  })

  it('appends JSON lines, and starts a new file past the size limit', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nocha-perf-'))
    const file = path.join(dir, 'logs', 'nocha-perf.jsonl')
    recordPerf([{ kind: 'boot', ms: 900, at: now, path: '/' }], file)
    recordPerf([{ kind: 'nav', ms: 80, at: now, path: '/todo' }], file)
    expect(fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l).kind)).toEqual(['boot', 'nav'])
    fs.appendFileSync(file, 'x'.repeat(5_000_001))
    recordPerf([{ kind: 'tap', ms: 10, at: now, path: '/' }], file)
    expect(fs.existsSync(path.join(dir, 'logs', 'nocha-perf.1.jsonl'))).toBe(true)
    expect(fs.readFileSync(file, 'utf8').trim().split('\n')).toHaveLength(1)
    fs.rmSync(dir, { recursive: true, force: true })
  })
})
