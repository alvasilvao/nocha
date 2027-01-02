import fs from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { calendarItems } from '#/server/calendar.server'
import { addCalendar, listCalendars, outsideEvents, ownerOf, refreshCalendar, removeCalendar } from '#/server/outside-calendars.server'
import { ROOT } from '#/server/paths.server'

const URL_ = 'https://calendar.google.com/calendar/ical/me%40example.com/private-abc/basic.ics'
const ics = (...events: string[]) =>
  ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:test', 'X-WR-CALNAME:Work', ...events, 'END:VCALENDAR'].join('\r\n')
const event = (uid: string, ...lines: string[]) => ['BEGIN:VEVENT', `UID:${uid}`, ...lines, 'END:VEVENT'].join('\r\n')
const FILE = ics(
  event('one', 'DTSTART:20261224T090000', 'DTEND:20261224T100000', 'SUMMARY:Dentist', 'LOCATION:Main St', 'DESCRIPTION:<b>Bring</b> card'),
  event('weekly', 'DTSTART:20261201T140000', 'DTEND:20261201T143000', 'RRULE:FREQ=WEEKLY', 'EXDATE:20261215T140000', 'SUMMARY:Standup'),
  event('weekly', 'RECURRENCE-ID:20261222T140000', 'DTSTART:20261223T160000', 'DTEND:20261223T163000', 'SUMMARY:Standup (moved)'),
  event('trip', 'DTSTART;VALUE=DATE:20261226', 'DTEND;VALUE=DATE:20261228', 'SUMMARY:Trip'),
  event('night', 'DTSTART:20261229T220000', 'DTEND:20261230T010000', 'SUMMARY:Night train'),
  event('no', 'DTSTART:20261224T120000', 'SUMMARY:Declined', 'ATTENDEE;PARTSTAT=DECLINED:mailto:me@example.com'),
  event('gone', 'DTSTART:20261224T130000', 'SUMMARY:Cancelled', 'STATUS:CANCELLED'),
)
const served = async () => FILE

beforeEach(() => {
  for (const c of listCalendars()) removeCalendar(c.id)
})

const seen = async (from: string, to: string) =>
  (await outsideEvents(from, to, served)).map((x) => `${x.day} ${x.time === null ? 'all day' : new Date(x.time).toTimeString().slice(0, 5)} ${x.title}`).sort()

describe('outside calendars', () => {
  it('shows events: repeating ones with their exceptions, several days, past midnight', async () => {
    await addCalendar(URL_, '', served)
    expect(await seen('2026-12-15', '2026-12-31')).toEqual([
      '2026-12-23 16:00 Standup (moved)',
      '2026-12-24 09:00 Dentist',
      '2026-12-26 all day Trip',
      '2026-12-27 all day Trip',
      '2026-12-29 14:00 Standup',
      '2026-12-29 22:00 Night train',
      '2026-12-30 00:00 Night train',
    ])
  })

  it('are on the calendar, their text plain, the address only in .env', async () => {
    await addCalendar(URL_, 'Mine', served)
    const item = (await calendarItems('2026-12-24', '2026-12-24')).find((x) => x.title === 'Dentist')!
    expect(item).toMatchObject({ kind: 'event', sub: 'Mine', location: 'Main St', description: 'Bring card' })
    expect(JSON.stringify(listCalendars())).not.toContain('private-abc')
    expect(fs.readFileSync(path.join(ROOT, '.env'), 'utf8')).toMatch(/^NOCHA_CALENDARS_SECRET=[\w-]+$/m)
  })

  it('keeps the last copy when a fetch fails, and forgets a removed one', async () => {
    await addCalendar(URL_, '', served)
    const [c] = listCalendars()
    expect(c.name).toBe('Work')
    await refreshCalendar(c.id, async () => null)
    expect(listCalendars()[0].failed).toBe(true)
    expect(await seen('2026-12-24', '2026-12-24')).toEqual(['2026-12-24 09:00 Dentist'])
    removeCalendar(c.id)
    expect(await seen('2026-12-24', '2026-12-24')).toEqual([])
    expect(fs.readdirSync(path.join(ROOT, 'state', 'calendars'))).toEqual([])
  })

  it('refuses what isn’t a calendar, and the same one twice', async () => {
    await expect(addCalendar('ftp://x', '', served)).rejects.toThrow('https://')
    await expect(addCalendar(URL_, '', async () => '<html></html>')).rejects.toThrow('isn’t an iCal')
    await expect(addCalendar(URL_, '', async () => null)).rejects.toThrow('Couldn’t read')
    await addCalendar(URL_.replace('https:', 'webcal:'), '', served)
    await expect(addCalendar(URL_, '', served)).rejects.toThrow('already')
  })

  it("knows whose a Google address is", () => {
    expect(ownerOf(URL_)).toBe('me@example.com')
    expect(ownerOf('https://example.com/cal.ics')).toBeNull()
  })
})

it('a repeating event from long ago falls on its own weekday', async () => {
  const days = async (uid: string, ...lines: string[]) => {
    for (const c of listCalendars()) removeCalendar(c.id)
    await addCalendar(URL_, '', async () => ics(event(uid, ...lines, 'SUMMARY:x')))
    return (await outsideEvents('2027-02-01', '2027-02-28', served)).map((x) => x.day).sort()
  }
  const saturdays = ['2027-02-06', '2027-02-13', '2027-02-20', '2027-02-27']
  expect(await days('plain', 'DTSTART:20240106T100000', 'DTEND:20240106T110000', 'RRULE:FREQ=WEEKLY')).toEqual(saturdays)
  expect(await days('byday', 'DTSTART:20240106T100000', 'DTEND:20240106T110000', 'RRULE:FREQ=WEEKLY;BYDAY=SA')).toEqual(saturdays)
  expect(await days('two', 'DTSTART:20240106T100000', 'DTEND:20240106T110000', 'RRULE:FREQ=WEEKLY;INTERVAL=2')).toEqual(['2027-02-13', '2027-02-27'])
  expect(await days('allday', 'DTSTART;VALUE=DATE:20240106', 'DTEND;VALUE=DATE:20240107', 'RRULE:FREQ=WEEKLY')).toEqual(saturdays)
})
