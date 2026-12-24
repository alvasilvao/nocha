// A Nocha with nothing to answer replies (nocha.toml's `reply = ""`): a plain inbox. Posts still take my
// replies; no bot answers them, the DMs take no questions and Schedule is hidden. Set before the
// server modules load, as an install's nocha.toml would be.
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

fs.mkdirSync(process.env.NOCHA_HOME!, { recursive: true })
fs.writeFileSync(path.join(process.env.NOCHA_HOME!, 'nocha.toml'), 'reply = ""\n')

const { replyCommand } = await import('#/server/paths.server')
const { postMessage } = await import('#/server/messages.server')
const { threadInfo } = await import('#/server/threads.server')
const { startReply } = await import('#/server/answers.server')
const { askClaude } = await import('#/server/agent.server')
const { vault } = await import('./helpers')

describe('no reply command', () => {
  it('is none', () => {
    expect(replyCommand()).toBeNull()
  })

  it('takes my replies on a Claude run’s post, and no bot answers them', async () => {
    vault({})
    const post = postMessage({ channel: 'quiet', body: '# Result', note: 'day-1', meta: { claudeSession: '6f1c2d3e-4a5b-4c6d-8e7f-0a1b2c3d4e5f' } })
    const info = threadInfo([post]).get(post)!
    expect(info.canReply).toBe(true)
    expect(info.botAnswers).toBe(false)
    const reply = postMessage({ channel: 'quiet', body: 'A question?', author: 'me', threadId: post })
    await expect(startReply(reply)).rejects.toThrow('No bot answers')
  })

  it('takes no questions in a DM', async () => {
    await expect(askClaude('What did I write yesterday?')).rejects.toThrow('Nothing answers questions')
  })
})
