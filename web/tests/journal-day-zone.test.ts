// The Journal's days are their notes' days, also after a move to another time zone.
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { byDay, placeIn } from '#/components/messages/days'
import { channelPage } from '#/server/channels.server'
import { db } from '#/server/db.server'
import { syncFeeds } from '#/server/feeds.server'
import { NOTES_DIR, refresh } from '#/server/notes.server'
import { vault } from './helpers'

const before = process.env.TZ
afterEach(() => {
  vi.useRealTimers()
  if (before === undefined) delete process.env.TZ
  else process.env.TZ = before
})

it('days made in Stockholm keep their titles in Santiago', () => {
  process.env.TZ = 'Europe/Stockholm'
  db.exec('DELETE FROM messages WHERE thread_id IS NOT NULL; DELETE FROM messages')
  const made = { 'Daily/2027-01-01': '2027-01-01T08:25:44Z', 'Daily/2027-01-02': '2027-01-01T23:19:07Z', 'Daily/2027-01-05': '2026-12-30T21:03:00Z' }
  vault(Object.fromEntries(Object.keys(made).map((id) => [id, 'A day'])))
  for (const [id, at] of Object.entries(made)) fs.utimesSync(path.join(NOTES_DIR, `${id}.md`), new Date(at), new Date(at))
  refresh({ force: true })
  syncFeeds({ force: true })
  process.env.TZ = 'America/Santiago'
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-02T09:00:00Z') })
  const { name } = db.prepare("SELECT name FROM channels WHERE id = 'daily'").get() as { name: string }
  const page = channelPage(name)
  if (!page || !('messages' in page)) throw new Error('no channel')
  const titles = byDay(page.messages).flatMap((d) => d.messages.map((m, i) => placeIn(d.messages[i - 1], m).title))
  expect(titles).toEqual(['Yesterday', 'Today', 'Tuesday 5 January'])
})
