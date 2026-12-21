// The sidebar's newest post per channel comes from an index alone (db.server.ts), not from the posts.
import { expect, it } from 'vitest'
import { db } from '#/server/db.server'

it('reads no post for a channel’s newest one', () => {
  const plan = db
    .prepare('EXPLAIN QUERY PLAN SELECT MAX(created_at) FROM messages m WHERE m.channel_id = ? AND m.thread_id IS NULL AND m.hidden_at IS NULL')
    .all('x') as { detail: string }[]
  expect(plan.map((p) => p.detail).join()).toContain('messages_channel_newest')
})
