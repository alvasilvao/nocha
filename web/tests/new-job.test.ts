// New job (server/new-job.server.ts, lib/schedule-words.ts): the templates, making a
// job with days and several times (bin/job-new, for real, on the test's data folder), and refusing a
// schedule the scheduler wouldn't take.

import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { entryWords, formatEntry, parseEntry } from '#/lib/schedule-words'
import { clearJobsCache, listJobs } from '#/server/jobs.server'
import { jobTemplates, makeCustomJob, makeJob } from '#/server/new-job.server'
import { ROOT } from '#/server/paths.server'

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
  it('lists the templates', async () => {
    const t = await jobTemplates()
    expect(t.find((x) => x.name === 'brief')).toMatchObject({ post: { kind: 'channel' }, needsNotes: false })
    expect(t.find((x) => x.name === 'check-in')?.needsNotes).toBe(true)
  })

  it('keeps the time zone of a job tied to a place', async () => {
    fs.mkdirSync(path.join(ROOT, 'jobs'), { recursive: true })
    clearJobsCache()
    const here = await makeJob({ template: 'brief', label: 'Quiet', icon: '', schedule: ['07:00'], instructions: '' })
    const there = await makeJob({ template: 'brief', label: 'Loud', icon: '', schedule: ['07:00'], timezone: 'Europe/Rome', instructions: '' })
    expect((await listJobs()).jobs.map((x) => [x.name, x.timezone])).toEqual(expect.arrayContaining([[here.name, ''], [there.name, 'Europe/Rome']]))
    for (const { name } of [here, there]) fs.rmSync(path.join(ROOT, 'jobs', name), { recursive: true, force: true })
    clearJobsCache()
  })

  it('makes a job of my own: its prompt, and what every agent can reach', async () => {
    fs.mkdirSync(path.join(ROOT, 'jobs'), { recursive: true })
    clearJobsCache()
    const { name } = await makeCustomJob({ label: 'Next step', icon: '🧭', schedule: ['20:00'], prompt: 'Suggest one next step.', instructions: '' })
    expect(fs.readFileSync(path.join(ROOT, 'jobs', name, 'job.toml'), 'utf8')).not.toContain('[rules]')
    expect(fs.readFileSync(path.join(ROOT, 'jobs', name, 'prompt.md'), 'utf8')).toMatch(/^Suggest one next step\./)
    const { rules } = (await listJobs()).jobs.find((x) => x.name === name)!
    expect(rules.web).toBe(true)
    for (const places of [rules.read, rules.write]) expect(places).toContain('notes')
    fs.rmSync(path.join(ROOT, 'jobs', name), { recursive: true, force: true })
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
