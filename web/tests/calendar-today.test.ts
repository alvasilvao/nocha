// What a job with `calendar = true` is given (/api/calendar-today): times, titles and links, nothing else.
import { describe, expect, it } from 'vitest'
import { addCalendar, todayForRuns } from '#/server/outside-calendars.server'

const ics = `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
UID:a
DTSTART:20261224T150000
DTEND:20261224T160000
SUMMARY:Tea [with] guests
LOCATION:Secret street 1
DESCRIPTION:private words
ATTENDEE:mailto:someone@example.com
END:VEVENT
END:VCALENDAR`

describe('today for a run', () => {
  it('holds no place, description or guests', async () => {
    const fetcher = async () => ics
    await addCalendar('https://example.com/a.ics', 'Home', fetcher)
    const day = await todayForRuns(new Date(2026, 11, 24, 7), fetcher)
    expect(day).toMatchObject({ calendars: 1, stale: [], events: [{ when: '15:00–16:00', title: 'Tea with guests' }] })
    expect(Object.keys(day.events[0]).sort()).toEqual(['href', 'title', 'when'])
    expect(JSON.stringify(day)).not.toMatch(/Secret|private|someone/)
  })
})
