// The time zone everything here happens in: when jobs run, which day a note is, the calendar's hours, reminders on to-dos.
// The one chosen in Settings → Profile (nocha.toml's `timezone`), else the install's (TZ in .env). Changed without a
// restart: this process takes it at once, and the scheduler at its next look (lib/nocha_home.py use_time_zone). It's
// also changed from outside, in Nocha's DM (lib/dm_actions.py) or by hand: watchTimeZone sees that. Server only.
import fs from 'node:fs'
import path from 'node:path'
import { forgetPlannedRuns } from './calendar.server'
import { keepTimeZone } from './notes-place.server'
import { forgetParsed } from './outside-calendars.server'
import { ROOT, chosenTimeZone, readTimeZone } from './paths.server'

/** Node reads the zone again when TZ is set; what Nocha starts gets it too. */
function take(zone: string) {
  if (!zone || zone === process.env.TZ) return
  process.env.TZ = zone
  // Worked out on the clock there was.
  forgetPlannedRuns()
  forgetParsed()
}

const changedAt = () => fs.statSync(path.join(ROOT, 'nocha.toml'), { throwIfNoEntry: false })?.mtimeMs ?? 0
let seen = 0

/** Takes the chosen one, when Nocha starts. */
export function startTimeZone() {
  seen = changedAt()
  take(chosenTimeZone())
}

/** Takes one chosen elsewhere since: asked now and then (plugins/background.ts). Never throws. */
export function watchTimeZone() {
  try {
    const at = changedAt()
    if (at === seen) return
    seen = at
    take(readTimeZone())
  } catch (e) {
    console.error('time zone:', e)
  }
}

/** Keeps this one and uses it from now on. */
export function setTimeZone(zone: string) {
  keepTimeZone(zone)
  take(zone)
}
