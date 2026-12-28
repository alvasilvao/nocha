// The DM with the default agent: a question in it is a note post of mine in DMs/Nocha/, answered in
// its thread (the question is its own first "reply"), follow-ups continue it. The reply command is
// never started: setLauncher replaces it.
import fs from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { AGENT, askClaude, ensureAgentChannel, moveOldDmFolder, questionNoteName } from '#/server/agent.server'
import { DM_CHANNEL } from '#/lib/dm'
import { syncFeeds } from '#/server/feeds.server'
import { db } from '#/server/db.server'
import { postMessage } from '#/server/messages.server'
import { NOTES_DIR, refresh } from '#/server/notes.server'
import { flushAll } from '#/server/push.server'
import { clearRuns } from '#/server/answer-runs.server'
import { REPLIES_DIR, applyStatus, setLauncher, startReply } from '#/server/answers.server'
import { threadInfo } from '#/server/threads.server'
import { read, vault } from './helpers'

let launched: { unit: string; specFile: string; maxSec?: number }[] = []
setLauncher(async (unit, specFile, opts) => {
  launched.push({ unit, specFile, maxSec: opts?.maxSec })
})

beforeEach(async () => {
  await flushAll()
  launched = []
  clearRuns()
})

const S1 = '11111111-2222-4333-8444-555555555555'
const spec = (id: number) => JSON.parse(fs.readFileSync(path.join(REPLIES_DIR(), `${id}.json`), 'utf8'))

describe('the DM with the default agent', () => {
  it('is made with its folder DMs/Nocha/, tagged, when asked for it', () => {
    vault({})
    db.prepare('DELETE FROM channels WHERE id = ?').run(DM_CHANNEL)
    expect(ensureAgentChannel()).toBe('DMs/Nocha')
    expect(fs.readFileSync(path.join(NOTES_DIR, 'DMs', 'Nocha', '.channel'), 'utf8')).toContain(DM_CHANNEL)
    const ch = db.prepare('SELECT name, icon, label, folder FROM channels WHERE id = ?').get(DM_CHANNEL)
    // The default agent's DM (lib/dm.ts): shown as Nocha until the agents' sync names it.
    expect(ch).toEqual({ name: DM_CHANNEL, icon: '🟧', label: 'Nocha', folder: 'DMs/Nocha' })
    expect(ensureAgentChannel()).toBe('DMs/Nocha') // again: nothing changes
  })

  it('is there without a folder until the first question: nothing written in the vault on start', () => {
    vault({})
    db.prepare('DELETE FROM channels WHERE id = ?').run(DM_CHANNEL)
    expect(ensureAgentChannel({ folder: false })).toBeNull()
    expect(fs.existsSync(path.join(NOTES_DIR, 'DMs', 'Nocha'))).toBe(false)
    expect(db.prepare('SELECT id FROM channels WHERE id = ?').get(DM_CHANNEL)).toEqual({ id: DM_CHANNEL })
    expect(ensureAgentChannel()).toBe('DMs/Nocha')
    expect(fs.existsSync(path.join(NOTES_DIR, 'DMs', 'Nocha', '.channel'))).toBe(true)
  })

  it('names a question’s note after when and its first words', () => {
    const at = new Date(2026, 11, 15, 9, 5)
    expect(questionNoteName('What about **sourdough starter**: from when?\nmore', at)).toBe('2026-12-15 0905 What about sourdough starter from when')
    expect(questionNoteName('a/b [x] #y', at)).toBe('2026-12-15 0905 a b x y')
    expect(questionNoteName('   ', at)).toBe('2026-12-15 0905')
  })
})

describe('its folder from when it was #claude', () => {
  it('moves to DMs/Nocha/ with its posts, threads and links, and #claude never comes back', async () => {
    vault({
      'Claude/2026-12-15 1629 Hello': 'Hello?\n',
      'Claude/Threads/2026-12-15 1629 Hello': 'Thread on [[Claude/2026-12-15 1629 Hello]]\n',
      'Topics/Links': 'See [[Claude/2026-12-15 1629 Hello]].\n',
    })
    fs.writeFileSync(path.join(NOTES_DIR, 'Claude', '.channel'), 'channel: claude\n')
    ensureAgentChannel({ folder: false })
    db.prepare('UPDATE channels SET folder = NULL WHERE folder = ?').run('Claude')
    db.prepare('UPDATE channels SET folder = ? WHERE id = ?').run('Claude', DM_CHANNEL)
    refresh({ force: true })
    syncFeeds({ force: true }) // the old tag is read as this DM's
    const post = () => db.prepare(`SELECT id, channel_id, hidden_at FROM messages WHERE note_id = ?`)
    const before = post().get('Claude/2026-12-15 1629 Hello') as { id: number; channel_id: string }
    expect(before.channel_id).toBe(DM_CHANNEL)

    moveOldDmFolder()
    expect(fs.existsSync(path.join(NOTES_DIR, 'Claude'))).toBe(false)
    expect(post().get('DMs/Nocha/2026-12-15 1629 Hello')).toEqual({ id: before.id, channel_id: DM_CHANNEL, hidden_at: null })
    expect(read('DMs/Nocha/Threads/2026-12-15 1629 Hello')).toContain('[[DMs/Nocha/2026-12-15 1629 Hello]]')
    expect(read('Topics/Links')).toContain('[[DMs/Nocha/2026-12-15 1629 Hello]]')
    expect(fs.readFileSync(path.join(NOTES_DIR, 'DMs', 'Nocha', '.channel'), 'utf8')).toContain(`channel: ${DM_CHANNEL}`)
    expect(db.prepare("SELECT 1 FROM channels WHERE id = 'claude'").get()).toBeUndefined()
    moveOldDmFolder() // again: nothing to move
    expect(ensureAgentChannel()).toBe('DMs/Nocha')
  })

  it('moves from DMs/Assistant/ too, from when the agent was called that, unless I call it so', () => {
    vault({ 'DMs/Assistant/2026-12-16 1000 Hey': 'Hey?\n', 'Topics/Links': 'See [[DMs/Assistant/2026-12-16 1000 Hey]].\n' })
    fs.writeFileSync(path.join(NOTES_DIR, 'DMs', 'Assistant', '.channel'), `channel: ${DM_CHANNEL}\n`)
    ensureAgentChannel({ folder: false })
    db.prepare('UPDATE channels SET folder = ?, bot_label = ? WHERE id = ?').run('DMs/Assistant', 'Assistant', DM_CHANNEL)
    refresh({ force: true })
    syncFeeds({ force: true })
    moveOldDmFolder()
    expect(fs.existsSync(path.join(NOTES_DIR, 'DMs', 'Assistant'))).toBe(true)

    db.prepare('UPDATE channels SET bot_label = NULL WHERE id = ?').run(DM_CHANNEL)
    const id = db.prepare('SELECT id FROM messages WHERE note_id = ?').pluck().get('DMs/Assistant/2026-12-16 1000 Hey')
    expect(id).toBeTruthy()
    moveOldDmFolder()
    expect(fs.existsSync(path.join(NOTES_DIR, 'DMs', 'Assistant'))).toBe(false)
    expect(db.prepare('SELECT id FROM messages WHERE note_id = ? AND hidden_at IS NULL').pluck().get('DMs/Nocha/2026-12-16 1000 Hey')).toBe(id)
    expect(read('Topics/Links')).toContain('[[DMs/Nocha/2026-12-16 1000 Hey]]')
    expect(ensureAgentChannel()).toBe('DMs/Nocha')
  })
})

describe('asking', () => {
  it('posts my question as a note in DMs/Nocha/ and starts an answer on it, in the notes vault', async () => {
    vault({})
    const { id, error } = await askClaude('  What about sourdough starter?  ')
    expect(error).toBeNull()
    const m = db.prepare('SELECT channel_id, author, body, note_id, meta, thread_id FROM messages WHERE id = ?').get(id) as {
      channel_id: string
      author: string
      body: string
      note_id: string
      meta: string
      thread_id: number | null
    }
    expect(m.channel_id).toBe(DM_CHANNEL)
    expect(m.author).toBe('me')
    expect(m.thread_id).toBeNull()
    expect(m.note_id).toMatch(/^DMs\/Nocha\/\d{4}-\d{2}-\d{2} \d{4} What about sourdough starter$/)
    expect(read(m.note_id)).toContain('What about sourdough starter?')
    expect(JSON.parse(m.meta)).toEqual({ agent: AGENT })

    expect(launched).toHaveLength(1)
    expect(launched[0].maxSec).toBe(1800)
    const s = spec(id)
    expect(s).toMatchObject({ replyId: id, threadId: id, channel: DM_CHANNEL, job: AGENT, agent: AGENT, question: true, session: null })
    expect(s.text.trim()).toBe('What about sourdough starter?')
    expect(s.history).toEqual([])

    const info = threadInfo([id]).get(id)!
    expect(info.botAnswers).toBe(true)
    expect(info.answering?.state).toBe('queued')
  })

  it('asked about a note: it starts with a link to it, and is still named by my words', async () => {
    vault({ 'People/Sofia': 'A friend\n' })
    const { id } = await askClaude('Where do they live?', DM_CHANNEL, 'People/Sofia')
    const noteId = db.prepare('SELECT note_id FROM messages WHERE id = ?').pluck().get(id) as string
    expect(noteId).toMatch(/ Where do they live$/)
    expect(read(noteId)).toContain('About [[People/Sofia]]\n\nWhere do they live?')
    expect(spec(id).text).toContain('About [[People/Sofia]]')
  })

  it('two questions with the same words in the same minute get two notes', async () => {
    vault({})
    const a = await askClaude('Same words')
    const b = await askClaude('Same words')
    const notes = db.prepare('SELECT note_id FROM messages WHERE id IN (?, ?) ORDER BY id').pluck().all(a.id, b.id) as string[]
    expect(new Set(notes).size).toBe(2)
    expect(notes[1]).toMatch(/ 2$/)
  })

  it('a follow-up continues the answer’s conversation, still in the vault, not as a question', async () => {
    vault({})
    const { id } = await askClaude('First question')
    clearRuns()
    launched = []
    postMessage({ channel: DM_CHANNEL, body: 'An answer', threadId: id, meta: { claudeSession: S1, replyTo: id } })
    const reply = postMessage({ channel: DM_CHANNEL, body: 'And then?', author: 'me', threadId: id })
    await startReply(reply)
    const s = spec(reply)
    expect(s).toMatchObject({ threadId: id, job: AGENT, agent: AGENT, question: false, session: S1 })
    expect(s.history.map((h: { who: string }) => h.who)).toEqual(['bot'])
    expect(launched[0].maxSec).toBe(1800)
  })

  it('only my questions in a DM are answered as questions; a job’s answers keep their limit', async () => {
    vault({})
    const plain = postMessage({ channel: 't-plain', body: 'mine', author: 'me' })
    await expect(startReply(plain)).rejects.toThrow()
    const fake = postMessage({ channel: 't-plain', body: 'a bot’s', meta: { agent: AGENT } })
    await expect(startReply(fake)).rejects.toThrow()
    expect(threadInfo([plain, fake]).get(fake)!.botAnswers).toBe(false)

    const job = postMessage({ channel: 't-job', body: '# R', note: 'day-1', meta: { claudeSession: S1, job: 't-job' } })
    const reply = postMessage({ channel: 't-job', body: 'Q?', author: 'me', threadId: job })
    await startReply(reply)
    expect(launched.at(-1)!.maxSec).toBe(1200)
    expect(spec(reply).agent).toBeUndefined()
  })
  it('bin/bot-reply’s status on a question shows: running with steps, then done; also after a Nocha restart', async () => {
    vault({})
    const { id } = await askClaude('Status?')
    expect(applyStatus({ replyId: id, state: 'running' })).toBe(true)
    expect(applyStatus({ replyId: id, state: 'step', text: '🔎 sourdough' })).toBe(true)
    let run = threadInfo([id]).get(id)!.answering!
    expect(run.state).toBe('running')
    expect(run.steps).toEqual(['🔎 sourdough'])
    clearRuns() // Nocha restarted
    expect(applyStatus({ replyId: id, state: 'step', text: '🌐 1177.se' })).toBe(true)
    run = threadInfo([id]).get(id)!.answering!
    expect(run.steps).toEqual(['🌐 1177.se'])
    expect(run.state).toBe('running')
    expect(applyStatus({ replyId: id, state: 'done' })).toBe(true)
    expect(threadInfo([id]).get(id)!.answering).toBeNull()
    // Not for a post of mine that isn't a question.
    const plain = postMessage({ channel: 't-plain', body: 'mine', author: 'me' })
    expect(applyStatus({ replyId: plain, state: 'running' })).toBe(false)
  })
})
