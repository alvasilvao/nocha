// New job (server/new-job.server.ts, lib/schedule-words.ts): the templates with their access, making a
// job with days and several times (bin/job-new, for real, on the test's data folder), and refusing a
// schedule the scheduler wouldn't take.

import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { entryWords, formatEntry, parseEntry } from '#/lib/schedule-words'
import { clearJobsCache, listJobs } from '#/server/jobs.server'
import { jobNeeds, jobTemplates, makeCustomJob, makeJob } from '#/server/new-job.server'
import { limitsNeeded } from '#/server/agents.server'
import { ROOT } from '#/server/paths.server'


const NARROW = 'web = true\nagents = false\nshell = false\nread = ["job"]\nwrite = ["job"]\ncommands = []\n'

describe('schedule words', () => {
  it('reads and writes the scheduler’s forms', () => {
    expect(parseEntry('7:05')).toEqual({ days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], time: '07:05' })
    expect(parseEntry('Mon..Fri 07:00')?.days).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri'])
    expect(parseEntry('Fri..Mon 09:00')?.days).toEqual(['Mon', 'Fri', 'Sat', 'Sun'])
    expect(parseEntry('Saturday,Sunday 09:30')?.days).toEqual(['Sat', 'Sun'])
    expect(parseEntry('25:00')).toBeNull()
    expect(parseEntry('soon')).toBeNull()
    expect(formatEntry({ days: ['Wed', 'Mon', 'Tue'], time: '06:00' })).toBe('Mon..Wed 06:00')
    expect(formatEntry({ days: ['Mon', 'Thu'], time: '18:30' })).toBe('Mon,Thu 18:30')
    expect(entryWords('Mon..Fri 07:00')).toBe('Mon–Fri at 07:00')
    expect(entryWords('07:00')).toBe('every day at 07:00')
  })
})

describe('New job', () => {
  it('lists the templates with what they may do', async () => {
    const t = await jobTemplates()
    const brief = t.find((x) => x.name === 'brief')!
    expect(brief.access.map((a) => a.text)).toContain('Can search and read the web')
    expect(brief.wide).toBe(false)
    expect(t.find((x) => x.name === 'check-in')?.access.some((a) => a.wide)).toBe(true)
    expect(brief.web).toBe(true)
    expect(brief.accessNoWeb.map((a) => a.text)).toEqual(['Can read: its own folder', 'Can write: its results', 'No web', 'Runs no commands', 'Can keep notes of its own, in its channel’s folder'])
  })

  it('makes a job without the web when it needs none, never with it when its template has none', async () => {
    fs.mkdirSync(path.join(ROOT, 'jobs'), { recursive: true })
    clearJobsCache()
    const { name } = await makeJob({ template: 'brief', label: 'Quiet', icon: '', schedule: ['07:00'], instructions: '', web: false })
    expect(fs.readFileSync(path.join(ROOT, 'jobs', name, 'job.toml'), 'utf8')).toMatch(/^web = false$/m)
    const kept = await makeJob({ template: 'brief', label: 'Loud', icon: '', schedule: ['07:00'], timezone: 'Europe/Rome', instructions: '' })
    expect((await listJobs()).jobs.map((x) => [x.name, x.timezone])).toEqual(expect.arrayContaining([[name, ''], [kept.name, 'Europe/Rome']]))
    expect(fs.readFileSync(path.join(ROOT, 'jobs', kept.name, 'job.toml'), 'utf8')).toMatch(/^web = true$/m)
    // check-in reads all the notes: Nocha allows it from the start.
    expect((await jobNeeds('check-in', true)).beyond).toEqual([])
    // Nocha narrowed by hand (without limits.toml it allows these): asked first, then widened.
    fs.mkdirSync(path.join(ROOT, 'agents', 'nocha'), { recursive: true })
    fs.writeFileSync(path.join(ROOT, 'agents', 'nocha', 'limits.toml'), NARROW)
    clearJobsCache()
    expect((await jobNeeds('brief', true)).beyond).toEqual([])
    expect((await jobNeeds('check-in', true)).beyond).toContain('reading all your notes')
    await expect(makeJob({ template: 'check-in', label: 'Eve', icon: '', schedule: ['21:00'], instructions: '' })).rejects.toThrow(/needs more than nocha has/)
    const none = await makeJob({ template: 'check-in', label: 'Eve', icon: '', schedule: ['21:00'], instructions: '', web: true, widen: true })
    expect((await jobNeeds('check-in', true)).beyond).toEqual([])
    expect(fs.readFileSync(path.join(ROOT, 'jobs', none.name, 'job.toml'), 'utf8')).toMatch(/^web = false$/m)
    for (const n of [name, kept.name, none.name]) fs.rmSync(path.join(ROOT, 'jobs', n), { recursive: true, force: true })
    fs.rmSync(path.join(ROOT, 'agents', 'nocha', 'limits.toml'), { force: true })
    clearJobsCache()
  })

  it('makes a job of my own: its prompt and rules, asked first when its agent doesn’t allow them', async () => {
    fs.mkdirSync(path.join(ROOT, 'jobs'), { recursive: true })
    fs.rmSync(path.join(ROOT, 'agents', 'nocha', 'limits.toml'), { force: true })
    clearJobsCache()
    const rules = { web: false, agents: false, shell: false, read: ['job', 'notes:Projects'], write: ['job:data'], commands: [] }
    expect((await limitsNeeded('nocha', rules)).beyond).toEqual([])
    // Nocha narrowed by hand (without limits.toml it allows these): asked first, then widened.
    fs.mkdirSync(path.join(ROOT, 'agents', 'nocha'), { recursive: true })
    fs.writeFileSync(path.join(ROOT, 'agents', 'nocha', 'limits.toml'), NARROW)
    clearJobsCache()
    expect((await limitsNeeded('nocha', rules)).beyond).toEqual(['reading your notes in Projects/'])
    const spec = { label: 'Next step', icon: '🧭', schedule: ['20:00'], prompt: 'Suggest one next step.', instructions: '', rules }
    await expect(makeCustomJob(spec)).rejects.toThrow(/needs more than nocha has/)
    const { name } = await makeCustomJob({ ...spec, widen: true })
    const toml = fs.readFileSync(path.join(ROOT, 'jobs', name, 'job.toml'), 'utf8')
    expect(toml).toMatch(/^read = \["job", "notes:Projects"\]$/m)
    expect(fs.readFileSync(path.join(ROOT, 'jobs', name, 'prompt.md'), 'utf8')).toMatch(/^Suggest one next step\./)
    fs.rmSync(path.join(ROOT, 'jobs', name), { recursive: true, force: true })
    // Without rules: what its agent can, and no more.
    const { rules: _, ...plain } = spec
    const same = await makeCustomJob(plain)
    expect(fs.readFileSync(path.join(ROOT, 'jobs', same.name, 'job.toml'), 'utf8')).not.toContain('[rules]')
    expect((await listJobs()).jobs.find((x) => x.name === same.name)?.rules).toMatchObject({ web: true, read: ['job', 'notes:Projects'], write: ['job:data'] })
    fs.rmSync(path.join(ROOT, 'jobs', same.name), { recursive: true, force: true })
    fs.rmSync(path.join(ROOT, 'agents', 'nocha', 'limits.toml'), { force: true })
    clearJobsCache()
  })

  it('makes a job with days and two times', async () => {
    fs.mkdirSync(path.join(ROOT, 'jobs'), { recursive: true })
    clearJobsCache()
    const { name } = await makeJob({
      template: 'lesson',
      label: 'Swedish',
      icon: '🇸🇪',
      schedule: ['Mon..Fri 06:30', 'Sat,Sun 09:00'],
      instructions: 'Swedish, A2.',
    })
    expect(name).toBe('lesson-swedish')
    const toml = fs.readFileSync(path.join(ROOT, 'jobs', name, 'job.toml'), 'utf8')
    expect(toml).toContain('schedule = ["Mon..Fri 06:30", "Sat,Sun 09:00"]')
    expect(toml).toContain('icon = "🇸🇪"')
    expect(fs.readFileSync(path.join(ROOT, 'jobs', name, 'instructions.md'), 'utf8')).toContain('Swedish, A2.')
  })

  it('refuses times too close, and no time', async () => {
    await expect(makeJob({ template: 'brief', label: 'x', icon: '', schedule: ['07:00', '07:30'], instructions: '' })).rejects.toThrow(/an hour apart/)
    await expect(makeJob({ template: 'brief', label: 'x', icon: '', schedule: [], instructions: '' })).rejects.toThrow(/When should it run/)
    expect(fs.existsSync(path.join(ROOT, 'jobs', 'brief-x'))).toBe(false)
  })
})
