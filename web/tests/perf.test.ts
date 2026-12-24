import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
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
