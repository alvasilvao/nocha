// /api/health: the database answers and the scheduler still looks (server/health.server.ts).
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { ROOT } from '#/server/db.server'
import { SCHEDULER_STALE_MS, health } from '#/server/health.server'

const local = (ms: number) => {
  // As lib/scheduler.py writes it: local time, no offset.
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}
const looked = (ms: number) => {
  fs.mkdirSync(path.join(ROOT, 'state', 'scheduler'), { recursive: true })
  fs.writeFileSync(path.join(ROOT, 'state', 'scheduler', 'state.json'), JSON.stringify({ tick: local(ms), last: {} }))
}

describe('health', () => {
  const now = Date.parse('2026-12-20T12:00:00Z')
  it('is well with a scheduler that looked a minute ago', () => {
    looked(now - 60_000)
    expect(health(now, true)).toEqual({ ok: true, db: true, scheduler: 'on', lookedAgoS: 60 })
  })
  it('is not with one that stopped looking', () => {
    looked(now - SCHEDULER_STALE_MS - 1000)
    expect(health(now, true)).toMatchObject({ ok: false, scheduler: 'stale' })
  })
  it('is, with the scheduler off (a trial) or not looked yet', () => {
    expect(health(now, false)).toMatchObject({ ok: true, scheduler: 'off' })
    fs.rmSync(path.join(ROOT, 'state', 'scheduler'), { recursive: true, force: true })
    expect(health(now, true)).toMatchObject({ ok: true, scheduler: 'none' })
  })
})
