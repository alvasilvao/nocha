// Whether Nocha is well (GET /api/health; compose.yml's healthcheck, bin/nocha status and update):
// its database answers, and the scheduler still looks each minute. Node logs an error it didn't
// expect rather than end, and a scheduler stuck in a look doesn't end either: neither would show
// otherwise. Server only.
import fs from 'node:fs'
import path from 'node:path'
import { ROOT, stmt } from '#/server/db.server'

/** The scheduler looks every minute; this long without a look, it's stuck. */
export const SCHEDULER_STALE_MS = 5 * 60_000

export type Health = { ok: boolean; db: boolean; scheduler: 'on' | 'off' | 'stale' | 'none'; lookedAgoS: number | null }

export function health(now = Date.now(), schedulerOn = process.env.NOCHA_SCHEDULER !== 'off', root = ROOT): Health {
  let db = false
  try {
    db = stmt('SELECT 1', true).get() === 1
  } catch {}
  let scheduler: Health['scheduler'] = 'off'
  let lookedAgoS: number | null = null
  if (schedulerOn) {
    try {
      // state.json's tick: this computer's local time, no offset (lib/scheduler.py), as Date reads it.
      const tick = JSON.parse(fs.readFileSync(path.join(root, 'state', 'scheduler', 'state.json'), 'utf8')).tick
      const at = typeof tick === 'string' ? new Date(tick).getTime() : NaN
      if (Number.isNaN(at)) scheduler = 'none'
      else {
        lookedAgoS = Math.round((now - at) / 1000)
        scheduler = now - at > SCHEDULER_STALE_MS ? 'stale' : 'on'
      }
    } catch {
      scheduler = 'none' // not looked yet (just started), or no state
    }
  }
  // A scheduler that hasn't looked yet is fine for a while: the container's start-up gives it time.
  return { ok: db && scheduler !== 'stale', db, scheduler, lookedAgoS }
}
