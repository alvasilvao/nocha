// A recording for an agent (routes/api/voice/capture.ts): written out and sent in that agent's DM; the agent
// gone meanwhile, it goes in the day's note instead, so a waiting one isn't stuck or lost.
import { beforeEach, expect, it, vi } from 'vitest'
import { vault, read } from './helpers'

vi.mock('#/server/voice.server', async (real) => ({ ...(await real<object>()), transcribe: async () => 'What about sourdough?' }))
const { Route } = await import('#/routes/api/voice/capture')
const { db } = await import('#/server/db.server')
const { setLauncher } = await import('#/server/answers.server')
setLauncher(async () => {})

const { POST } = (Route.options.server as unknown as { handlers: { POST: (c: { request: Request }) => Promise<Response> } }).handlers
const send = async (to: string) =>
  (await (await POST({ request: new Request(`http://localhost/api/voice/capture?to=${to}`, { method: 'POST', headers: { 'content-type': 'audio/wav' }, body: 'x' }) })).json()) as { id: string; postId?: number; asked?: boolean; notAsked?: boolean }

beforeEach(() => {
  vault({})
  db.prepare('INSERT OR IGNORE INTO channels (id, name, icon, label, created_at) VALUES (?, ?, ?, ?, ?)').run('dm-tutor', 'dm-tutor', '🎓', 'Tutor', 1)
})

it('goes in that agent’s DM; one queued as claude, in Nocha’s', async () => {
  for (const [to, id] of [['dm-tutor', 'dm-tutor'], ['claude', 'dm-nocha']]) {
    const r = await send(to)
    expect(r).toMatchObject({ id, asked: true })
    expect(db.prepare('SELECT channel_id, author FROM messages WHERE id = ?').get(r.postId)).toEqual({ channel_id: id, author: 'me' })
  }
})

it('the agent deleted meanwhile: in the day’s note, saying so', async () => {
  const r = await send('dm-gone')
  expect(r).toMatchObject({ notAsked: true })
  expect(read(r.id)).toContain('What about sourdough?')
})
