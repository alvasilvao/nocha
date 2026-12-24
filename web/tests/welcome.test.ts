// Setting up a new install (server/welcome.server.ts): the templates it offers, the first job it makes
// (bin/job-new, for real, on the test's data folder), and when Home opens it.

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { clearJobsCache } from '#/server/jobs.server'
import { galleryIdeas, makeJob } from '#/server/new-job.server'
import { NOTES_DIR } from '#/server/notes.server'
import { ROOT } from '#/server/paths.server'
import { addIdea, chooseNotesHistory, markWelcomeOpened, notesHistory, settleNotesHistory, setupState, templates, welcomeNeeded } from '#/server/welcome.server'

describe('a new install', () => {
  it('offers the templates, those that need no notes first', () => {
    const t = templates()
    const brief = t.find((x) => x.name === 'brief')
    expect(brief).toMatchObject({ icon: '📰', label: 'Brief', at: '07:00', needsNotes: false })
    expect(t.find((x) => x.name === 'study')?.needsNotes).toBe(true)
    expect(t.indexOf(brief!)).toBeLessThan(t.findIndex((x) => x.needsNotes))
  })

  it('offers the gallery, and adds an idea with one answer', async () => {
    fs.mkdirSync(path.join(ROOT, 'jobs'), { recursive: true })
    const ideas = await galleryIdeas()
    const team = ideas.find((i) => i.id === 'your-team')
    expect(team).toMatchObject({ template: 'brief', ask: 'Your team', example: 'Arsenal', needsNotes: false })
    expect(team?.access.map((a) => a.text)).toContain('Can search and read the web')

    const { name } = await addIdea('your-team', 'Arsenal')
    expect(name).toBe('brief-arsenal')
    const dir = path.join(ROOT, 'jobs', name)
    const toml = fs.readFileSync(path.join(dir, 'job.toml'), 'utf8')
    expect(toml).toContain('label = "Arsenal"')
    expect(toml).toContain('icon = "⚽"')
    expect(toml).toContain('schedule = ["08:00"]')
    expect(fs.readFileSync(path.join(dir, 'instructions.md'), 'utf8')).toContain('- Arsenal: the last result')
    // A first job turns the notes' history on.
    const history = path.join(ROOT, 'state', 'notes-history')
    expect(fs.readFileSync(history, 'utf8')).toBe('on\n')
    // And with it the note on how it all works, without a visit to Settings.
    const startHere = [path.join(NOTES_DIR, 'Start here.md'), path.join(ROOT, 'state', 'start-here')]
    expect(fs.existsSync(startHere[0])).toBe(true)
    await expect(addIdea('your-team', '  ')).rejects.toThrow(/Your team\?/)
    await expect(addIdea('nope', 'x')).rejects.toThrow(/no idea `nope`/)
    for (const p of [dir, history, ...startHere, path.join(NOTES_DIR, '.git')]) fs.rmSync(p, { recursive: true, force: true })
    clearJobsCache()
  })

  it('opens on a new install, and not once there’s a job', async () => {
    fs.mkdirSync(path.join(ROOT, 'jobs'), { recursive: true })
    clearJobsCache()
    expect(await welcomeNeeded()).toBe(true)
    const s = await setupState()
    expect(s).toMatchObject({ notes: { count: 0 }, history: { choice: null } })

    const { name } = await makeJob({ template: 'brief', label: 'Berlin', icon: '', schedule: ['06:30'], instructions: 'Berlin: news and the weather.' })
    expect(name).toBe('brief-berlin')
    const toml = fs.readFileSync(path.join(ROOT, 'jobs', name, 'job.toml'), 'utf8')
    expect(toml).toContain('label = "Berlin"')
    expect(toml).toContain('schedule = ["06:30"]')
    expect(toml).toContain('template = "brief"')
    expect(fs.readFileSync(path.join(ROOT, 'jobs', name, 'instructions.md'), 'utf8')).toContain('Berlin: news and the weather.')
    expect(await welcomeNeeded()).toBe(false)

    // The same label again gets its own name.
    expect((await makeJob({ template: 'brief', label: 'Berlin', icon: '', schedule: ['18:00'], instructions: '' })).name).toBe('brief-berlin-2')
  })

  it('says what the notes’ history is, and keeps your choice', async () => {
    const gitDir = path.join(NOTES_DIR, '.git')
    fs.rmSync(gitDir, { recursive: true, force: true })
    fs.rmSync(path.join(ROOT, 'state', 'notes-history'), { force: true })
    fs.symlinkSync('/etc', path.join(NOTES_DIR, 'elsewhere'))
    try {
      expect(await notesHistory()).toEqual({ choice: null, git: false, remotes: [], outside: ['elsewhere'] })
      // A repo of yours, with a remote: shown without its password.
      execFileSync('git', ['-C', NOTES_DIR, 'init', '-q'])
      execFileSync('git', ['-C', NOTES_DIR, 'remote', 'add', 'origin', 'https://me:secret@example.com/notes.git'])
      expect(await notesHistory()).toMatchObject({ git: true, remotes: ['https://example.com/notes.git'] })
      // Pushed somewhere: a first job doesn't turn the history on by itself.
      await settleNotesHistory()
      expect((await notesHistory()).choice).toBe('off')
      expect(await chooseNotesHistory(true)).toMatchObject({ choice: 'on' })
      await settleNotesHistory() // chosen: left as it is
      expect((await notesHistory()).choice).toBe('on')
      expect(await chooseNotesHistory(false)).toMatchObject({ choice: 'off' })
      expect(fs.readFileSync(path.join(ROOT, 'state', 'notes-history'), 'utf8')).toBe('off\n')
    } finally {
      fs.rmSync(path.join(NOTES_DIR, 'elsewhere'))
      fs.rmSync(gitDir, { recursive: true, force: true })
      fs.rmSync(path.join(ROOT, 'state', 'notes-history'), { force: true })
    }
  })

  it('refuses what it can’t make', async () => {
    await expect(makeJob({ template: 'nope', label: 'x', icon: '', schedule: ['07:00'], instructions: '' })).rejects.toThrow(/No template/)
    await expect(makeJob({ template: 'brief', label: 'x', icon: '', schedule: ['7pm'], instructions: '' })).rejects.toThrow()
  })

  it('writes the Start here note once the first step is answered, and a deleted one stays deleted', async () => {
    const file = path.join(NOTES_DIR, 'Start here.md')
    const choice = path.join(ROOT, 'state', 'notes-history')
    for (const f of [choice, file, path.join(ROOT, 'state', 'start-here')]) fs.rmSync(f, { force: true })
    expect((await setupState()).startHere).toBeNull() // nothing in the vault before the notes' history is chosen
    expect(fs.existsSync(file)).toBe(false)
    fs.writeFileSync(choice, 'off\n')
    expect((await setupState()).startHere).toBe('Start here')
    expect(fs.readFileSync(file, 'utf8')).toContain('# Start here')
    fs.rmSync(file)
    expect((await setupState()).startHere).toBeNull()
    expect(fs.existsSync(file)).toBe(false)
    fs.rmSync(choice, { force: true })
  })

  it('opens by itself only once', async () => {
    fs.rmSync(path.join(ROOT, 'jobs'), { recursive: true, force: true })
    fs.mkdirSync(path.join(ROOT, 'jobs'))
    clearJobsCache()
    expect(await welcomeNeeded()).toBe(true)
    markWelcomeOpened()
    expect(await welcomeNeeded()).toBe(false)
    fs.rmSync(path.join(ROOT, 'state', 'welcome-opened'))
  })
})
