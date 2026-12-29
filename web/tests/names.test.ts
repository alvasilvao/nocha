// What posts and notes are called in lists, and how days and times are written: one rule each.
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { calendarItems, sourceOf } from '#/server/calendar.server'
import { catchUpPosts } from '#/server/catch-up.server'
import { listDrafts, saveDraft } from '#/server/drafts.server'
import { postMessage } from '#/server/messages.server'
import { postTitle } from '#/server/post-title.server'
import { threadList, threadPage } from '#/server/thread-view.server'
import { dayLabel, shortDate, shortDay, whenAt, ymd } from '#/lib/dates'
import { findable, noteName } from '#/lib/post-title'

const channel = { icon: '⛅', label: 'Weather' }

it.each([
  ['# Tuesday: showers after 15:00, 14°\n\nRain is likely.', 'Tuesday: showers after 15:00, 14°'],
  ['# Sunday lunch at Ana’s', 'Sunday lunch at Ana’s'],
  ['# Rain — Tuesday looks worse', 'Rain — Tuesday looks worse'],
  ['# ⛅ Weather — showers', 'showers'],
  ['# Showers — Tuesday 2026-12-15', 'Showers'],
  ['# Showers — Tue 15 Dec 12:00', 'Showers'],
  ['# Showers - Tuesday', 'Showers'],
  // Nothing in the heading but its channel and day: the line after it.
  ['# ⛅ Weather — Monday 14 December\n*Dry all day.*', 'Dry all day.'],
  ['# Tuesday\nDry.', 'Dry.'],
  ['#idea build a tag page', '#idea build a tag page'],
  ['## Only a small heading', 'Only a small heading'],
])('a post’s title: %s', (md, title) => expect(postTitle(md, channel)).toBe(title))

it('is the same on Catch up, Threads, Drafts, its thread and the Calendar', async () => {
  const id = postMessage({ channel: 'n-weather', body: '# Tuesday: showers after 15:00\n\nRain is likely.' })
  postMessage({ channel: 'n-weather', body: 'Thanks', author: 'me', threadId: id })
  saveDraft(id, 'And tomorrow?')
  const today = ymd(new Date())
  expect({
    catchUp: catchUpPosts().find((p) => p.id === id)?.title,
    threads: threadList().find((t) => t.postId === id)?.title,
    drafts: listDrafts().find((d) => d.postId === id)?.title,
    thread: threadPage(id)?.title,
    calendar: (await calendarItems(today, today)).find((i) => i.id === `p:${id}`)?.title,
  }).toEqual(Object.fromEntries(['catchUp', 'threads', 'drafts', 'thread', 'calendar'].map((k) => [k, 'Tuesday: showers after 15:00'])))
})

describe('days', () => {
  beforeEach(() => void vi.useFakeTimers({ now: new Date(2026, 11, 29, 12) }))
  afterEach(() => void vi.useRealTimers())

  it('a note named by a day says the day', () => {
    expect(noteName('Daily/2026-12-29')).toBe('Tue 29 Dec')
    expect(noteName('2026-12-29 Ride')).toBe('Ride, Tue 29 Dec')
    expect(noteName('2025-01-02')).toBe('Thu 2 Jan 2025')
    expect(noteName('Projects/Boat')).toBe('Boat')
    expect(noteName('2026-12-29b')).toBe('2026-12-29b')
    expect(sourceOf('Daily/2026-12-29')).toBe('Tue 29 Dec note')
    expect(sourceOf('Jobs/Morning brief/2026-12-29')).toBe('Morning brief, Tue 29 Dec')
    expect(sourceOf('Jobs/Morning brief/Threads/2026-12-29')).toBe('Morning brief, Tue 29 Dec')
    expect(findable('2026-12-29')).toBe('Tue 29 Dec 2026-12-29')
  })

  it('are written one way', () => {
    const at = (m: number, d: number, y = 2026) => new Date(y, m - 1, d, 9, 5).getTime()
    expect([at(12, 28), at(12, 29), at(12, 30), at(1, 2, 2027), at(1, 9, 2027), at(12, 15)].map((t) => whenAt(t))).toEqual([
      'Yesterday 09:05', 'Today 09:05', 'Tomorrow 09:05', 'Sat 09:05', 'Sat 9 Jan 2027 09:05', 'Tue 15 Dec 09:05',
    ])
    expect(dayLabel('2026-12-30', '2026-12-29')).toBe('Tomorrow')
    expect(shortDay('2026-09-01')).toBe('Tue 1 Sep')
    expect(shortDate(at(9, 1))).toBe('1 Sep')
  })
})

it('no other file writes days and times itself: lib/dates.ts does', () => {
  const src = path.resolve(import.meta.dirname, '../src')
  const own = fs
    .readdirSync(src, { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.tsx?$/.test(f) && f !== 'lib/dates.ts')
    .filter((f) => /toLocale(Date|Time)String\(|new Date\([^)]*\)\.toLocaleString\(|\[['"]Sun['"], ?['"]Mon|\[['"]Jan(uary)?['"], ?['"]Feb/.test(fs.readFileSync(path.join(src, f), 'utf8')))
  // What jobs write into notes; a template's date format, as Obsidian has it.
  expect(own.sort()).toEqual(['server/job-notes.server.ts', 'server/periodic.server.ts'])
})
