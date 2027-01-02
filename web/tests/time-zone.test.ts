// The time zone chosen in Settings → Profile (server/time-zone.server.ts): kept in nocha.toml, used at once by the
// server and what it starts, and a name nobody knows changes nothing.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { withTop } from '#/server/notes-place.server'
import { ROOT, timeZone } from '#/server/paths.server'
import { setTimeZone, startTimeZone, watchTimeZone } from '#/server/time-zone.server'

const toml = path.join(ROOT, 'nocha.toml')
const before = process.env.TZ
afterEach(() => {
  if (before === undefined) delete process.env.TZ
  else process.env.TZ = before
})

const noon = new Date('2027-01-02T12:00:00Z')

it('is used at once, and kept', () => {
  setTimeZone('Europe/Stockholm')
  expect(timeZone()).toBe('Europe/Stockholm')
  expect(noon.getHours()).toBe(13)
  setTimeZone('America/Santiago')
  expect(timeZone()).toBe('America/Santiago')
  expect(noon.getHours()).toBe(9)
  expect(execFileSync('date', ['-d', '2027-01-02T12:00:00Z', '+%H'], { encoding: 'utf8' }).trim()).toBe('09')
  expect(fs.readFileSync(toml, 'utf8')).toBe('timezone = "America/Santiago"\n[folders]\ndaily = "Daily"\n')
  // The scripts read it, whatever they're started with.
  const script = execFileSync('python3', ['-c', 'import jobs, time; print(time.strftime("%z"))'], {
    encoding: 'utf8',
    env: { ...process.env, TZ: 'UTC', PYTHONPATH: path.join(process.env.NOCHA_CODE!, 'lib') },
  })
  expect(script.trim()).toMatch(/^-0[34]00$/)
})

it('a name that isn’t one changes nothing', () => {
  setTimeZone('Asia/Kolkata')
  const was = fs.readFileSync(toml, 'utf8')
  for (const bad of ['Mars/Olympus', '', '+03:00', 'UTC"\nhosts = ["x"]']) expect(() => setTimeZone(bad)).toThrow(/doesn’t know/)
  expect(fs.readFileSync(toml, 'utf8')).toBe(was)
  expect(timeZone()).toBe('Asia/Kolkata')
})

it('goes on top, never in a table', () => {
  expect(withTop('', 'timezone', 'UTC')).toBe('timezone = "UTC"\n')
  expect(withTop('notes = "/notes"\n\n[voice]\ntimezone = "x"\n', 'timezone', 'UTC')).toBe('timezone = "UTC"\nnotes = "/notes"\n\n[voice]\ntimezone = "x"\n')
  expect(withTop('notes = "/n"\ntimezone = "A/B" # mine\n[voice]\n', 'timezone', 'UTC')).toBe('notes = "/n"\ntimezone = "UTC"\n[voice]\n')
})

it('sees one chosen elsewhere: Nocha’s DM, or by hand', () => {
  setTimeZone('America/Santiago')
  startTimeZone()
  const text = fs.readFileSync(toml, 'utf8')
  const write = (t: string) => {
    fs.writeFileSync(toml, t)
    fs.utimesSync(toml, new Date(), new Date(Date.now() + 5000 + t.length))
    watchTimeZone()
  }
  write(text.replace('America/Santiago', 'Asia/Tokyo'))
  expect(timeZone()).toBe('Asia/Tokyo')
  expect(noon.getHours()).toBe(21)
  // Half-written, or nonsense: as it was.
  write('timezone = "Mars/Olympus"\n')
  expect(timeZone()).toBe('Asia/Tokyo')
  fs.writeFileSync(toml, text)
})
