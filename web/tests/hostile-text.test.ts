// Texts made to be slow or to break what reads them (server/time-limit.server.ts): a post, a saved page, a note, a calendar.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { drawnOf } from '#/server/drawn-blocks.server'
import { links, preview, renderMarkdown } from '#/server/markdown.server'
import { noteHtml } from '#/server/note-html.server'
import { addCalendar, listCalendars, outsideEvents, removeCalendar } from '#/server/outside-calendars.server'
import { postTitle } from '#/server/post-title.server'
import { limited } from '#/server/time-limit.server'
import { todoHtml } from '#/server/todos.server'

beforeEach(() => void vi.spyOn(console, 'error').mockImplementation((...a) => void (process.env.LOUD && console.log(...a))))
afterEach(() => vi.restoreAllMocks())

const took = (fn: () => unknown) => {
  const t = performance.now()
  fn()
  return performance.now() - t
}

it('limited: what it returns or throws, and no longer than it may', () => {
  expect(limited(1000, () => 7)).toBe(7)
  expect(() => limited(1000, () => { throw new Error('no') })).toThrow('no')
  expect(took(() => expect(() => limited(50, () => { for (;;); })).toThrow('timed out'))).toBeLessThan(1000)
  expect(limited(1000, () => 8)).toBe(8)
})

describe('a text', () => {
  it.each(['>', '- ', '1. '])('nested thousands deep in %j: shown as it’s written', (s) => {
    const md = s.repeat(20_000) + 'x <b>'
    expect(renderMarkdown(md)).toContain('x &lt;b&gt;')
    expect(links(md)).toEqual([])
    noteHtml(md, 'T')
    // What's drawn after it is as ever.
    expect(renderMarkdown('a[^1]\n\n[^1]: **b**')).toContain('class="footnotes"')
  })

  it.each((process.env.ALL_PATTERNS ? ['/a ', 'a.b@c ', '__a', '[a](', '> [!a] b\n', '[', '%%a', '==a', '![[a', '<a ', '> ', '|a', '- [ ] a\n'] : ['a@', '\n']))('of %j many times: never long', (s) => {
    const md = s.repeat(190_000 / s.length)
    for (const [fn, ms] of [[() => renderMarkdown(md), 4000], [() => links(md), 3000], [() => preview(md), 1000], [() => postTitle(md), 2000], [() => drawnOf(md), 4000], [() => noteHtml(md, 'T'), 8000], [() => todoHtml(md), 1000]] as const)
      expect(took(fn), fn.toString()).toBeLessThan(ms)
    // Not tried again.
    expect(took(() => noteHtml(md, 'T')) + took(() => renderMarkdown(md))).toBeLessThan(6000)
    expect(renderMarkdown('**ok**')).toBe('<p><strong>ok</strong></p>\n')
  }, 40_000)
})

describe('a calendar', () => {
  const event = (uid: string, rule: string) => ['BEGIN:VEVENT', `UID:${uid}`, 'DTSTART:20260101T100000', 'DTEND:20260101T110000', `SUMMARY:${uid}`, ...(rule ? [`RRULE:${rule}`] : []), 'END:VEVENT'].join('\r\n')
  const ics = (...rows: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:t', ...rows, 'END:VCALENDAR'].join('\r\n')
  afterEach(() => listCalendars().forEach((c) => removeCalendar(c.id)))

  it('with times that never come, or too many: those events left out, the others there', async () => {
    const text = ics(
      ...['DAILY', 'HOURLY', 'SECONDLY'].map((f) => event(f, `FREQ=${f};BYMONTH=2;BYMONTHDAY=30`)),
      ...Array.from({ length: 50 }, (_, i) => event(`every second ${i}`, 'FREQ=SECONDLY')),
      event('mine', 'FREQ=DAILY'),
      event('once', ''),
    )
    const t = performance.now()
    await addCalendar('https://calendar.test/a.ics', '', async () => text)
    const look = async (from: string, to: string) => new Set((await outsideEvents(from, to, async () => text)).map((e) => e.title))
    expect(await look('2026-01-01', '2026-01-02')).toContain('once')
    expect(performance.now() - t).toBeLessThan(12_000)
    for (let i = 0; i < 3; i++) await look('2026-03-01', '2026-03-02')
    expect(await look('2026-03-01', '2026-03-02')).toContain('mine')
  }, 60_000)
})
