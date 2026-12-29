// A post is drawn by its `look`, which the server gives it: the same one from every page that shows it.
import { expect, it } from 'vitest'
import { calendarPost } from '#/server/calendar.server'
import { catchUp } from '#/server/catch-up.server'
import { channelPage } from '#/server/channels.server'
import { db } from '#/server/db.server'
import { lookOf } from '#/server/message-view.server'
import { postMessage } from '#/server/messages.server'
import { threadPage } from '#/server/thread-view.server'

it('by what the message is', () => {
  const look = (channel_id: string, note_id: string | null = null, thread_id: number | null = null) => lookOf({ channel_id, note_id, thread_id })
  expect(look('daily', 'Daily/2026-01-05')).toBe('day')
  expect(look('daily', 'Daily/Ideas')).toBe('chat')
  expect(look('daily')).toBe('chat')
  expect(look('italian')).toBe('entry')
  expect(look('italian', 'Jobs/Italian/Vocabulary')).toBe('entry')
  expect(look('dm-tutor')).toBe('chat')
  expect(look('italian', null, 7)).toBe('chat')
})

it.each([
  ['look-feed', null, 'entry'],
  ['look-feed', 'Jobs/Look/Vocabulary', 'entry'],
  ['daily', 'Daily/2026-01-05', 'day'],
])('the same on its channel, pinned, in its thread, on Catch up and on the Calendar: %s %s', (channel, noteId, look) => {
  const id = postMessage({ channel, body: '# Hello' })
  if (noteId) db.prepare('UPDATE messages SET note_id = ? WHERE id = ?').run(noteId, id)
  const page = channelPage((db.prepare('SELECT name FROM channels WHERE id = ?').get(channel) as { name: string }).name)
  if (!page || !('messages' in page)) throw new Error('no channel')
  const shown = {
    channel: [...page.pinned, ...page.messages].find((m) => m.id === id)?.look,
    thread: threadPage(id)?.post.look,
    catchUp: catchUp().flatMap((c) => c.messages).find((m) => m.id === id)?.look,
    calendar: calendarPost(id)?.look,
  }
  expect(shown).toEqual({ channel: look, thread: look, catchUp: look, calendar: look })
})
