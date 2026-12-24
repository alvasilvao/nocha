// Long texts and old calendars don't stop the server.
import { expect, it } from 'vitest'
import ICAL from 'ical.js'
import { renderMarkdown } from '#/server/markdown.server'
import { itemsOf, parseCalendar } from '#/server/outside-calendars.server'
import { excerpt, retargetLinks, targetsOf } from '#/server/notes-text.server'

const took = (f: () => void) => {
  const t = performance.now()
  f()
  return performance.now() - t
}

it('renders a long post in about as long as its length says', () => {
  const escapes = 'a \\* b \\_ c '.repeat(12_000)
  const lines = 'some words, and a line\n\n'.repeat(8_000)
  // Quadratic, the first took over 5 s.
  expect(took(() => renderMarkdown(escapes))).toBeLessThan(2500)
  expect(took(() => renderMarkdown(lines))).toBeLessThan(2500)
}, 30_000)

it('finds links, tags and block ids wherever they are', () => {
  const html = renderMarkdown('a \\* [[One]] b \\_ #tag c **[[Two]] #x** \\* d ^ab12\n\nword![[no]]\n\n> \\* [[Three]] #y\n\n![[Four]]\n')
  for (const x of ['>One<', '>Two<', '>Three<', 'data-tag="tag"', 'data-tag="x"', 'data-tag="y"', 'data-block="ab12"', 'embed']) expect(html).toContain(x)
})

it('reads links out of runs of brackets in about as long as their length says', () => {
  const read = (n: number) => {
    const run = '['.repeat(n)
    return took(() => [targetsOf(run), excerpt(run), retargetLinks(run, () => 'x')])
  }
  // Against itself, so a slow computer doesn't matter: 4 times the length takes about 4 times as long; quadratic, it took 16.
  const short = Math.min(read(15_000), read(15_000))
  expect(read(60_000) / short).toBeLessThan(9)
}, 30_000)

const cal = (...events: string[]) => parseCalendar(['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:t', ...events, 'END:VCALENDAR'].join('\r\n'))
const event = (uid: string, ...l: string[]) => ['BEGIN:VEVENT', `UID:${uid}`, `SUMMARY:${uid}`, ...l, 'END:VEVENT'].join('\r\n')
const C = { id: 'c', name: 'C', color: '#000', url: 'https://example.com/x.ics' }

it('an old repeating event has the same times as counted from its first', () => {
  const rules = ['FREQ=DAILY', 'FREQ=DAILY;INTERVAL=3', 'FREQ=DAILY;BYDAY=MO,WE,FR', 'FREQ=DAILY;BYMONTH=12', 'FREQ=WEEKLY', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH,SU', 'FREQ=WEEKLY;INTERVAL=3;WKST=SU;BYDAY=SU,SA', 'FREQ=WEEKLY;UNTIL=20261226T000000', 'FREQ=DAILY;COUNT=3000', 'FREQ=MONTHLY;BYMONTHDAY=-1', 'FREQ=YEARLY']
  for (const [from, to] of [['2026-12-01', '2027-01-10'], ['2026-03-20', '2026-04-05'], ['2019-01-05', '2019-01-20']])
    for (const start of ['20190107T093000', '20181230T233000']) {
      const got = cal(...rules.map((r, i) => event(`e${i}`, `DTSTART:${start}`, `DURATION:PT${i % 2 ? 1 : 30}H`, `RRULE:${r}`, 'EXDATE:20261224T093000', 'RDATE:20261225T120000')))
      const ours = itemsOf(got, C, from, to).map((x) => `${x.title} ${x.day} ${x.time}`)
      const fromMs = new Date(`${from}T00:00:00`).getTime()
      const toMs = new Date(`${to}T00:00:00`).getTime() + 86_400_000
      const slow: string[] = []
      for (const e of got.series) {
        const it = e.iterator()
        for (let t = it.next() as ICAL.Time | null; t && t.toJSDate().getTime() < toMs; t = it.next() as ICAL.Time | null) if (t.toJSDate().getTime() >= fromMs) slow.push(`${e.summary} ${t.toJSDate().getTime()}`)
      }
      expect(ours.length).toBeGreaterThan(0)
      // Those that start in these days (one can also run on from before them).
      const starts = new Set(itemsOf(got, C, from, to).map((x) => `${x.title} ${/^e:c:[^:]+:(-?\d+):/.exec(x.id)![1]}`).filter((x) => Number(x.split(' ')[1]) >= fromMs))
      expect([...starts].sort()).toEqual([...new Set(slow)].sort())
    }
})

it('is quick for daily events since years ago', () => {
  const old = cal(...Array.from({ length: 20 }, (_, i) => event(`d${i}`, 'DTSTART:20160101T090000', 'DURATION:PT1H', 'RRULE:FREQ=DAILY')))
  let n = 0
  expect(took(() => void (n = itemsOf(old, C, '2026-12-01', '2026-12-31').length))).toBeLessThan(400)
  expect(n).toBe(20 * 31)
})
