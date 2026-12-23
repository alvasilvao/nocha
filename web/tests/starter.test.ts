// Superpower your notes (server/starter.server.ts): its four jobs, made for real on the test's data folder.
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { NOTES_DIR } from '#/server/notes.server'
import { ROOT } from '#/server/paths.server'
import { startDay, starter } from '#/server/starter.server'

// bin/study-add opens Nocha's home page: never the one running on this computer.
process.env.NOCHA_URL = 'http://127.0.0.1:9/'

const job = (name: string, file = 'job.toml') => fs.readFileSync(path.join(ROOT, 'jobs', name, file), 'utf8')

describe('superpower your notes', () => {
  it('asks for what it needs before making anything', async () => {
    fs.mkdirSync(path.join(ROOT, 'jobs'), { recursive: true })
    expect((await starter()).missing).toEqual(['checkin', 'review', 'picks', 'brief', 'tutor'])
    await expect(startDay({ parts: ['brief'], city: ' ', topic: '', history: false })).rejects.toThrow('Your city?')
    await expect(startDay({ parts: ['checkin', 'tutor'], city: '', topic: '', history: false })).rejects.toThrow('What are you learning?')
    expect(fs.readdirSync(path.join(ROOT, 'jobs'))).toEqual([])
    expect((await starter()).historyChosen).toBe(false)
  })

  it('makes its jobs, and none twice', async () => {
    const all = { parts: ['checkin', 'review', 'picks', 'brief', 'tutor'] as const, city: 'Berlin', topic: 'Italian', history: false }
    const made = await startDay({ ...all, parts: [...all.parts] })
    expect(made.map((m) => [m.name, m.now])).toEqual([
      ['study-italian', true],
      ['brief-berlin', true],
      ['check-in', false],
      ['daily-review', false],
      ['picks', false],
    ])
    expect(job('study-italian')).toContain('label = "Italian"')
    expect(fs.readFileSync(path.join(NOTES_DIR, 'Study', 'Italian.md'), 'utf8')).toContain('Learn Italian.')
    expect(job('brief-berlin', 'instructions.md')).toContain('Berlin: the weather today')
    expect(job('check-in')).toContain('schedule = ["21:00"]')
    expect(job('daily-review')).toContain('template = "daily-review"')
    expect((await starter()).missing).toEqual([])
    expect((await starter()).historyChosen).toBe(true)
    expect(await startDay({ ...all, parts: [...all.parts] })).toEqual([])
  })
})
