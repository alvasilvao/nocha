// Superpower your notes (server/starter.server.ts): its jobs, made for real on the test's data folder.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { NOTES_DIR } from '#/server/notes.server'
import { startQueued } from '#/server/first-runs.server'
import { ROOT } from '#/server/paths.server'
import { firstRuns } from '#/lib/starter-parts'
import { listAgentInfo } from '#/server/agents.server'
import { startDay, starter } from '#/server/starter.server'

// bin/study-add opens Nocha's home page: never the one running on this computer.
process.env.NOCHA_URL = 'http://127.0.0.1:9/'
// Not signed in, and a runner that only notes what it was asked to start: never a real run.
const tools = fs.mkdtempSync(path.join(os.tmpdir(), 'nocha-starter-'))
const started = path.join(tools, 'started')
const script = (name: string, body: string) => {
  const file = path.join(tools, name)
  fs.writeFileSync(file, `#!/bin/sh\n${body}\n`, { mode: 0o755 })
  return file
}
process.env.CLAUDE_LOGIN = script('claude-login', `echo '{"loggedIn": false}'`)
process.env.NOCHA_RUNS = script('nocha-runs', `echo "$2" >> ${started}`)

const job = (name: string, file = 'job.toml') => fs.readFileSync(path.join(ROOT, 'jobs', name, file), 'utf8')

describe('superpower your notes', () => {
  it('asks for what it needs before making anything', async () => {
    fs.mkdirSync(path.join(ROOT, 'jobs'), { recursive: true })
    expect((await starter()).missing).toEqual(['checkin', 'review', 'recaps', 'morning', 'picks', 'city', 'tutor'])
    await expect(startDay({ parts: ['city'], city: ' ', topic: '' })).rejects.toThrow('Your city?')
    await expect(startDay({ parts: ['checkin', 'tutor'], city: '', topic: '' })).rejects.toThrow('What are you learning?')
    expect(fs.readdirSync(path.join(ROOT, 'jobs'))).toEqual([])
    expect((await starter()).startsHistory).toBe(true)
  })

  // Longer than the usual 5 s: it makes nine jobs for real, which takes GitHub's computers about that.
  it('makes its jobs, and none twice', { timeout: 30_000 }, async () => {
    const all = { parts: ['checkin', 'review', 'recaps', 'morning', 'picks', 'city', 'tutor'] as const, city: 'Berlin', topic: 'Italian' }
    const made = await startDay({ ...all, parts: [...all.parts] })
    expect(made.map((m) => [m.name, m.now])).toEqual([
      ['study-italian', true],
      ['city', true],
      ['check-in', false],
      ['daily-review', false],
      ['weekly-recap', false],
      ['monthly-recap', false],
      ['morning', false],
      ['picks', false],
    ])
    expect(job('study-italian')).toContain('label = "Italian"')
    expect(fs.readFileSync(path.join(NOTES_DIR, 'Study', 'Italian.md'), 'utf8')).toContain('Learn Italian.')
    // One city for both: City's own, and Morning's weather.
    for (const name of ['city', 'morning']) expect(job(name, 'instructions.md')).toContain('\n- City: Berlin\n')
    expect(job('city')).toContain('template = "city"')
    expect(fs.existsSync(path.join(ROOT, 'jobs', 'morning', 'weather.py'))).toBe(true)
    expect(job('check-in')).toContain('schedule = ["21:00"]')
    expect(job('morning')).toContain('calendar = true')
    // The days are Journal's, the lessons Tutor's, the rest Nocha's.
    for (const name of ['check-in', 'daily-review', 'weekly-recap', 'monthly-recap', 'morning']) expect(job(name)).toContain('agent = "journal"')
    expect(job('study-italian')).toContain('agent = "tutor"')
    for (const name of ['picks', 'picks-topics', 'city']) expect(job(name)).not.toMatch(/^agent =/m)
    const { agents, errors } = await listAgentInfo()
    expect(errors).toEqual({})
    expect(agents.map((a) => [a.id, a.limits?.web, /^Who I am: /.test(a.soul)])).toEqual([['nocha', true, true], ['journal', false, true], ['tutor', true, true]])
    // Picks is two jobs: the one that reads the notes has no web.
    expect(job('picks')).toContain('web = true')
    expect(job('picks-topics')).toContain('web = false')
    expect(job('daily-review')).toContain('template = "daily-review"')
    expect(job('weekly-recap')).toContain('schedule = ["Sun 22:00"]')
    expect(job('monthly-recap')).toContain('schedule = ["1st 08:00"]')
    expect((await starter()).missing).toEqual([])
    expect((await starter()).startsHistory).toBe(false)
    expect(fs.readFileSync(path.join(ROOT, 'state', 'notes-history'), 'utf8')).toBe('on\n')
    expect(await startDay({ ...all, parts: [...all.parts] })).toEqual([])

    // The two that run at once wait for the sign-in, then start once.
    expect(fs.existsSync(started)).toBe(false)
    await startQueued()
    await startQueued()
    expect(fs.readFileSync(started, 'utf8')).toBe('study-italian\ncity\n')
  })

  it('an agent of yours called Journal keeps its limits: a job past them is Nocha’s', async () => {
    fs.rmSync(path.join(ROOT, 'jobs', 'check-in'), { recursive: true })
    fs.rmSync(path.join(ROOT, 'jobs', 'weekly-recap'), { recursive: true })
    const limits = path.join(ROOT, 'agents', 'journal', 'limits.toml')
    for (const name of ['daily-review', 'monthly-recap', 'morning']) fs.rmSync(path.join(ROOT, 'jobs', name), { recursive: true })
    const narrow = 'web = true\nread = ["job"]\nwrite = ["job"]\n'
    fs.writeFileSync(limits, narrow)
    await startDay({ parts: ['checkin', 'recaps', 'morning'], city: '', topic: '' })
    expect(job('morning', 'instructions.md')).not.toMatch(/^- City:/m) // no city, no weather
    expect(job('check-in')).not.toMatch(/^agent =/m)
    expect(job('weekly-recap')).toContain('agent = "journal"')
    expect(fs.readFileSync(limits, 'utf8')).toBe(narrow)
  })

  it('says when the first posts come, soonest first', () => {
    const when = (at: string) => firstRuns(['checkin', 'review', 'morning', 'city'], new Date(`2026-03-10T${at}:00`)).map((r) => `${r.part} ${r.when}`)
    expect(when('15:00')).toEqual(['checkin Today 21:00', 'review Tomorrow 02:00', 'morning Tomorrow 07:00'])
    expect(when('01:00')).toEqual(['review Today 02:00', 'morning Today 07:00', 'checkin Today 21:00'])
  })
})
