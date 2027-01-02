// The time zone everything here happens in: when jobs run, which day a note is, the calendar's hours, reminders on to-dos.
// The one chosen in Settings → Profile (nocha.toml's `timezone`), else the install's (TZ in .env). Changed without a
// restart: this process takes it at once, and the scheduler at its next look (lib/nocha_home.py use_time_zone). Server only.
import { forgetPlannedRuns } from './calendar.server'
import { keepTimeZone } from './notes-place.server'
import { forgetParsed } from './outside-calendars.server'
import { chosenTimeZone } from './paths.server'

/** The one in use, by the name it was chosen by (Node has old ones for some: Asia/Calcutta). */
export const timeZone = () => process.env.TZ || new Intl.DateTimeFormat().resolvedOptions().timeZone

/** Takes the chosen one, when Nocha starts. Node reads the zone again when TZ is set; what Nocha starts gets it too. */
export function startTimeZone() {
  const zone = chosenTimeZone()
  if (zone) process.env.TZ = zone
}

/** Keeps this one and uses it from now on. */
export function setTimeZone(zone: string) {
  keepTimeZone(zone)
  process.env.TZ = zone
  // Worked out on the clock there was.
  forgetPlannedRuns()
  forgetParsed()
}
