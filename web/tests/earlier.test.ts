// Catch up's Earlier (server/catch-up.server.ts): what's been read, over the channels Catch up covers.
import { expect, it } from 'vitest'
import { catchUp, earlierPosts } from '#/server/catch-up.server'
import { moveCursor } from '#/server/channels.server'
import { db } from '#/server/db.server'
import { postMessage } from '#/server/messages.server'

const DAY = 86_400_000
const titles = () => earlierPosts().map((p) => p.title)

it('a post goes from Catch up to Earlier once read, newest first; not mine, answers, hidden, muted or old ones', () => {
  const now = Date.now()
  const post = (channel: string, body: string, ago: number, more = {}) => postMessage({ channel, body, createdAt: now - ago, ...more })
  post('e-old', '# Too old', 31 * DAY)
  const older = post('e-one', '# Older', 2 * DAY)
  post('e-one', 'My own', 1.5 * DAY, { author: 'me' })
  const hidden = post('e-one', '# Hidden', DAY)
  post('e-one', 'An answer', DAY, { threadId: older })
  post('e-muted', '# Muted', DAY)
  const newer = post('e-two', '# Newer', DAY)
  db.prepare('UPDATE messages SET hidden_at = 1 WHERE id = ?').run(hidden)
  db.prepare("UPDATE channels SET muted = 1 WHERE id = 'e-muted'").run()
  expect(titles()).toEqual([])
  for (const c of ['e-old', 'e-one', 'e-muted', 'e-two']) moveCursor(c, newer, false)
  expect(titles()).toEqual(['Newer', 'Older'])
  const late = post('e-two', '# Unread', 0)
  expect(titles()).toEqual(['Newer', 'Older'])
  expect(catchUp().map((c) => c.upToId)).toEqual([late])
})
