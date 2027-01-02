// The Agents page (server/agents.server.ts): agents with their jobs, through the real bin/agent and
// bin/nocha-runs on this test's data folder; changes show at once, and posts follow their agent.
import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { agentsPage, housekeeping, limitsNeeded, moveJob, newAgent, pauseJob, scheduleJob, editAgent, deleteAgent, editJob, deleteJob } from '#/server/agents.server'
import { ROOT, db } from '#/server/db.server'
import { syncFeeds } from '#/server/feeds.server'
import { postMessage } from '#/server/messages.server'
import { NOTES_DIR } from '#/server/notes.server'
import { read, vault } from './helpers'

function job(name: string, toml: string) {
  const dir = path.join(ROOT, 'jobs', name)
  fs.mkdirSync(path.join(dir, 'data'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'job.toml'), toml)
  fs.writeFileSync(path.join(dir, 'prompt.md'), 'Do it.\n')
}

const authorOf = (id: number) => db.prepare('SELECT author_name, author_icon FROM messages WHERE id = ?').get(id)

beforeAll(() => {
  job('rust', 'label = "Rust"\nicon = "🦀"\nschedule = ["05:00"]\n')
  job('swedish', 'label = "Swedish"\nicon = "🇸🇪"\nschedule = ["05:20"]\n')
})

describe('the Agents page', () => {
  it('has every job under the default agent at first', async () => {
    const { agents } = await agentsPage()
    expect(agents.map((a) => a.id)).toEqual(['nocha'])
    expect(agents[0].jobs.map((j) => j.name).sort()).toEqual(['rust', 'swedish'])
    const rust = agents[0].jobs.find((j) => j.name === 'rust')!
    // Times in ms, as every page's dates are.
    expect(rust.next).toBeGreaterThan(Date.now())
    expect(rust.when).toBe('daily 05:00')
    // What it may do, in plain words, on every job: without rules of its own, what its agent can.
    expect(rust.access.map((x) => x.text)).toContain('Can run: note, page, video-search')
    expect(rust.access.length).toBeGreaterThan(1)
  })

  it('makes an agent, moves jobs to it, and its posts are its', async () => {
    const post = postMessage({ channel: 'rust', channelInfo: { label: 'Rust', icon: '🦀' }, body: 'Lesson' })
    expect(authorOf(post)).toEqual({ author_name: 'Rust', author_icon: '🦀' })
    const { id } = await newAgent({ label: 'Tutor', icon: '🎓', about: 'Teaches me' })
    expect(id).toBe('tutor')
    await moveJob('rust', 'tutor')
    let { agents } = await agentsPage()
    expect(agents.map((a) => [a.id, a.jobs.map((j) => j.name)])).toEqual([
      ['nocha', ['swedish']],
      ['tutor', ['rust']],
    ])
    expect(authorOf(post)).toEqual({ author_name: 'tutor', author_icon: '🎓' })
    await editAgent('tutor', { label: 'Teacher' })
    expect(authorOf(post)).toEqual({ author_name: 'teacher', author_icon: '🎓' })
    // A new post in its channel: the agent's too (the channel remembers who posts in it).
    expect(authorOf(postMessage({ channel: 'rust', body: 'Lesson 2' }))).toEqual({ author_name: 'teacher', author_icon: '🎓' })
    await deleteAgent('teacher')
    ;({ agents } = await agentsPage())
    expect(agents.map((a) => a.id)).toEqual(['nocha'])
    expect(authorOf(post)).toEqual({ author_name: 'nocha', author_icon: '🟧' })
  })

  it('pauses a job and changes its times', async () => {
    await pauseJob('swedish', true)
    let s = (await agentsPage()).agents[0].jobs.find((j) => j.name === 'swedish')!
    expect([s.paused, s.next, s.schedule]).toEqual([true, null, ['05:20']])
    await pauseJob('swedish', false)
    await scheduleJob('swedish', ['Mon..Fri 06:00'])
    s = (await agentsPage()).agents[0].jobs.find((j) => j.name === 'swedish')!
    expect([s.paused, s.schedule]).toEqual([false, ['Mon..Fri 06:00']])
    await expect(scheduleJob('swedish', ['06:00', '06:30'])).rejects.toThrow(/hour apart/)
  })

  it('gives an agent a soul and limits, and says what widening them adds', async () => {
    const wide = { web: true, agents: false, shell: false, read: ['job', 'notes:Study'], write: ['job'], commands: ['cargo'] }
    expect((await limitsNeeded(null, wide)).beyond).toEqual(['reading your notes in Study/', 'running cargo'])
    const { id } = await newAgent({ label: 'Coach', icon: '🏃', soul: 'A calm coach.', limits: wide })
    const coach = (await agentsPage()).agents.find((a) => a.id === id)!
    expect(coach.soul).toBe('A calm coach.')
    expect(coach.limits?.read).toEqual(['job', 'notes:Study'])
    expect(coach.limitsAccess.map((x) => x.text)).toContain('Can run: cargo')
    expect((await limitsNeeded(id, { ...wide, read: ['job', 'notes:Daily'] })).beyond).toEqual(['reading your notes in Daily/'])
    // A job moved to it goes without what it doesn't have, and it says so.
    job('diary', 'label = "Diary"\n[rules]\nread = ["job", "notes:Daily"]\n')
    expect((await moveJob('diary', id)).held).toEqual(['reading your notes in Daily/'])
    fs.rmSync(path.join(ROOT, 'jobs', 'diary'), { recursive: true, force: true })
    await deleteAgent(id)
  })

  it('leaves the housekeeping to Settings', async () => {
    const rows = await housekeeping()
    expect(rows.map((r) => r.id)).toEqual(expect.arrayContaining(['nocha-sync', 'notes-commit', 'nocha-backup']))
  })
})

describe('a job, edited and deleted', () => {
  it('shows its new name in its channel at once, then is gone while its posts stay', async () => {
    job('news', 'label = "News"\nicon = "📰"\n')
    const post = postMessage({ channel: 'news', channelInfo: { name: 'news', label: 'News', icon: '📰' }, body: 'Today' })
    await editJob('news', { label: 'World news', icon: '🌍', instructions: 'Short.' })
    expect(db.prepare('SELECT name, label, icon FROM channels WHERE id = ?').get('news')).toEqual({ name: 'world-news', label: 'World news', icon: '🌍' })
    const card = (await agentsPage()).agents[0].jobs.find((j) => j.name === 'news')!
    expect([card.instructions, card.ownPrompt]).toEqual(['Short.', true])
    await deleteJob('news')
    expect((await agentsPage()).agents[0].jobs.map((j) => j.name)).not.toContain('news')
    expect(db.prepare('SELECT body FROM messages WHERE id = ?').get(post)).toBeTruthy()
  })
})

describe('renaming a study topic', () => {
  it('renames its note and lessons with it, with the links, and refuses a taken name', async () => {
    job('study-go', 'label = "Go"\nicon = "🐹"\ntemplate = "study"\n')
    vault({
      'Study/Go': '## Covered\n- [[Study/Go/2026-01-01|One]]\n',
      'Study/Go/2026-01-01': 'Lesson',
      'Study/Taken': 'Mine',
      Elsewhere: 'See [[Go]] and [[Study/Go/2026-01-01]]',
    })
    fs.writeFileSync(path.join(NOTES_DIR, 'Study', 'Go', '.channel'), 'channel: study-go\n')
    syncFeeds()

    await expect(editJob('study-go', { label: 'Taken' })).rejects.toThrow('already has notes')
    expect(read('Study/Go/2026-01-01')).toBe('Lesson')

    await editJob('study-go', { label: 'Golang' })
    expect(read('Study/Golang')).toContain('[[Study/Golang/2026-01-01|One]]')
    expect(read('Elsewhere')).toBe('See [[Golang]] and [[Study/Golang/2026-01-01]]')
    expect(fs.existsSync(path.join(NOTES_DIR, 'Study', 'Go'))).toBe(false)
    expect(db.prepare('SELECT folder, label FROM channels WHERE id = ?').get('study-go')).toEqual({ folder: 'Study/Golang', label: 'Golang' })
    expect(db.prepare('SELECT note_id FROM messages WHERE channel_id = ? AND hidden_at IS NULL').pluck().all('study-go')).toEqual(['Study/Golang/2026-01-01'])

    // Only the case.
    await editJob('study-go', { label: 'GoLang' })
    expect(fs.readdirSync(path.join(NOTES_DIR, 'Study')).filter((n) => n.toLowerCase().startsWith('golang')).sort()).toEqual(['GoLang', 'GoLang.md'])
  })
})
