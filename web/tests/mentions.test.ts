// @agent in a thread: who's named, who can be, and what the reply command is told (server/mentions.server.ts).
import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { askClaude } from '#/server/agent.server'
import { newAgent, syncAgentAuthors } from '#/server/agents.server'
import { clearRuns } from '#/server/answer-runs.server'
import { REPLIES_DIR, setLauncher } from '#/server/answers.server'
import { db } from '#/server/db.server'
import { postMessage } from '#/server/messages.server'
import { sendReply } from '#/server/thread-actions.server'
import { threadNoteOf } from '#/server/thread-notes.server'
import { threadPage } from '#/server/thread-view.server'
import { mentionMenu, mentionedAgents } from '#/lib/mentions'
import { read, vault } from './helpers'

const AGENTS = [
  { id: 'tutor', label: 'Tutor', icon: '🎓' },
  { id: 'tutor-two', label: 'Tutor Two', icon: '🎓' },
  { id: 'scout', label: 'Scout', icon: '🔭' },
]

describe('who a reply names', () => {
  it('by name or id, whatever the case, the longest name', () => {
    expect(mentionedAgents('@Tutor why?', AGENTS)).toEqual(['tutor'])
    expect(mentionedAgents('what do you say, @tutor?', AGENTS)).toEqual(['tutor'])
    expect(mentionedAgents('@tutor two, and you', AGENTS)).toEqual(['tutor-two'])
    expect(mentionedAgents('(@Scout) and @Tutor. @scout', AGENTS)).toEqual(['scout', 'tutor'])
  })
  it('not in an address, another word, a quote or code', () => {
    for (const t of ['me@tutor', '@tutorial', '@tutor.com', '@tutor-like', '> @Tutor said', '`@Tutor`', '```\n@Tutor\n```', '@nobody', 'tutor'])
      expect(mentionedAgents(t, AGENTS), t).toEqual([])
  })
  it('the menu while a name is typed', () => {
    expect(mentionMenu('ask @tu', 7, AGENTS)).toMatchObject({ from: 4, agents: [{ id: 'tutor' }, { id: 'tutor-two' }] })
    expect(mentionMenu('@', 1, AGENTS)!.agents).toHaveLength(3)
    expect(mentionMenu('@tu and more', 3, AGENTS)!.from).toBe(0)
    for (const t of ['me@tu', '@tutor ', '@zz', 'hi']) expect(mentionMenu(t, t.length, AGENTS), t).toBeNull()
  })
})

const S1 = '11111111-2222-4333-8444-555555555555'
const S2 = '66666666-7777-4888-9999-aaaaaaaaaaaa'
let launched = 0
let n = 0
setLauncher(async () => void launched++)
const spec = (id: number) => JSON.parse(fs.readFileSync(path.join(REPLIES_DIR(), `${id}.json`), 'utf8'))
const jobPost = (channel: string) =>
  postMessage({
    channel,
    body: '# Found',
    note: `day-${++n}`,
    author: channel,
    authorName: 'Scout',
    meta: { claudeSession: S1, job: channel },
    channelInfo: { label: channel },
  })
const tutorSays = (channel: string, threadId: number, replyTo: number) =>
  postMessage({ channel, threadId, body: 'SECRET', author: 'dm-tutor', authorName: 'Tutor', meta: { replyTo, mention: 'tutor' } })

describe('asking an agent in a thread', () => {
  beforeAll(async () => {
    await newAgent({ label: 'Tutor', icon: '🎓', about: 'Teaches me.' })
    await newAgent({ label: 'Scout', icon: '🔭' })
    await syncAgentAuthors()
  })
  beforeEach(() => {
    vault({})
    clearRuns()
    launched = 0
  })

  it('answers as that agent, from a new conversation, with no DM folder', async () => {
    const p = jobPost('m-ask')
    const r = await sendReply(p, '@Tutor what do you think?')
    expect(r.error).toBeNull()
    const s = spec(r.id)
    expect(s).toMatchObject({ agent: 'claude', mention: 'tutor', session: null, question: false, post: { name: 'Scout' } })
    expect(s.dmContext).toContain("You're Tutor")
    expect(s.dmFolder).toBeUndefined()
    expect(threadPage(p)!.answering!.who).toBe('Tutor')
  })

  it('then a plain reply still continues the post’s own conversation, told of the exchange', async () => {
    const p = jobPost('m-back')
    const asked = await sendReply(p, '@Tutor?')
    tutorSays('m-back', p, asked.id)
    clearRuns()
    const r = await sendReply(p, 'And you?')
    const s = spec(r.id)
    expect(s).toMatchObject({ job: 'm-back', session: S1 })
    expect(s.mention).toBeUndefined()
    expect(s.agent).toBeUndefined()
    expect(s.history).toMatchObject([
      { who: 'me', mention: 'Tutor' },
      { who: 'bot', mention: 'Tutor', text: 'SECRET' },
    ])
  })

  it('its answer isn’t in the thread’s note, only a link to it', async () => {
    const p = jobPost('m-note')
    const asked = await sendReply(p, '@Tutor?')
    const a = tutorSays('m-note', p, asked.id)
    const note = db.prepare('SELECT note_id FROM messages WHERE id = ?').pluck().get(p) as string
    const text = read(threadNoteOf(note))!
    expect(text).toContain('@Tutor?')
    expect(text).toContain(`/messages/${a}`)
    expect(text).not.toContain('SECRET')
  })

  it('on a post without a conversation of its own, Nocha answers by default, and @ asks another once', async () => {
    const p = postMessage({ channel: 'm-mine', body: 'A thought', author: 'me' })
    expect(threadPage(p)).toMatchObject({ botAnswers: false, answers: 'Nocha' })
    expect(threadPage(p)!.mentionable.map((a) => a.id)).toEqual(['scout', 'tutor'])
    const r = await sendReply(p, '@Tutor thoughts?')
    expect(spec(r.id).mention).toBe('tutor')
    expect(spec(r.id).byDefault).toBeUndefined()
    clearRuns()
    expect(threadPage(p)).toMatchObject({ unanswered: r.id })
    tutorSays('m-mine', p, r.id)
    expect(threadPage(p)).toMatchObject({ botAnswers: false, unanswered: null })
    const next = await sendReply(p, 'Thanks')
    expect(spec(next.id)).toMatchObject({ mention: 'assistant', byDefault: true, session: null })
    expect(launched).toBe(2)
  })

  it('on another’s post without one, the agent it’s by answers, else Nocha', async () => {
    const by = (authorName: string) => postMessage({ channel: 'm-by', body: 'x', author: 'm-by', authorName })
    const scout = by('Scout')
    expect(threadPage(scout)!.answers).toBe('Scout')
    expect(spec((await sendReply(scout, 'More?')).id)).toMatchObject({ mention: 'scout', byDefault: true })
    expect(threadPage(by('Alerts'))!.answers).toBe('Nocha')
  })

  it('the thread’s own agent isn’t a mention: it answers as always', async () => {
    const p = jobPost('m-own')
    expect(threadPage(p)!.mentionable.map((a) => a.id)).toEqual(['assistant', 'tutor'])
    const r = await sendReply(p, '@Scout more?')
    expect(spec(r.id)).toMatchObject({ job: 'm-own', session: S1 })
    expect(spec(r.id).mention).toBeUndefined()
  })

  it('works in another agent’s DM', async () => {
    const q = await askClaude('A question')
    postMessage({ channel: 'dm-assistant', threadId: q.id, body: 'An answer', meta: { claudeSession: S2, replyTo: q.id } })
    clearRuns()
    expect(threadPage(q.id)!.mentionable.map((a) => a.id)).toEqual(['scout', 'tutor'])
    const r = await sendReply(q.id, '@Tutor and you?')
    expect(spec(r.id)).toMatchObject({ mention: 'tutor', session: null })
    expect(spec(r.id).dmContext).toContain("You're Tutor")
  })

  it('two at once are refused, and nothing is sent', async () => {
    const p = jobPost('m-two')
    await expect(sendReply(p, '@Tutor @Nocha?')).rejects.toThrow(/one agent/)
    expect(threadPage(p)!.replies).toHaveLength(0)
  })
})
