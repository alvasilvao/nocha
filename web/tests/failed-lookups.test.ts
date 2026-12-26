// What can't be read is not "there is none": settings, and the jobs, when the tools that read them fail.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

const tools = fs.mkdtempSync(path.join(os.tmpdir(), 'nocha-failed-'))
const tries = path.join(tools, 'tries')
const real = process.env.NOCHA_CODE!
const reader = process.env.JOB_CONFIG!
/** A checkout whose nocha-config fails the first `times` times. */
function code(times: number) {
  const dir = fs.mkdtempSync(path.join(tools, 'code-'))
  fs.mkdirSync(path.join(dir, 'bin'))
  fs.writeFileSync(
    path.join(dir, 'bin', 'nocha-config'),
    `#!/bin/sh\necho x >>${tries}\n[ "$(wc -l <${tries})" -gt ${times} ] || { echo no >&2; exit 1; }\nexec ${real}/bin/nocha-config "$@"\n`,
    { mode: 0o755 },
  )
  fs.rmSync(tries, { force: true })
  return dir
}
const broken = path.join(tools, 'broken')
fs.writeFileSync(broken, '#!/bin/sh\necho "it broke" >&2\nexit 1\n', { mode: 0o755 })

afterEach(() => {
  process.env.NOCHA_CODE = real
  process.env.JOB_CONFIG = reader
  vi.resetModules()
  vi.restoreAllMocks()
})

describe('settings that can’t be read', () => {
  it('are asked for again, then used as they are', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    process.env.NOCHA_CODE = code(2)
    vi.resetModules()
    const { folders } = await import('#/server/paths.server')
    expect(folders().daily).toBe('Daily') // the test's nocha.toml
  })

  it('are never made up', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    process.env.NOCHA_CODE = code(99)
    vi.resetModules()
    const { folders, notesDir } = await import('#/server/paths.server')
    expect(() => folders()).toThrow('can’t read its settings')
    const notes = process.env.NOTES_DIR
    delete process.env.NOTES_DIR
    try {
      expect(() => notesDir()).toThrow('can’t read its settings')
    } finally {
      process.env.NOTES_DIR = notes
    }
  })
})

describe('jobs that can’t be asked', () => {
  it('stop what would decide by them, and are asked again', async () => {
    fs.mkdirSync(path.join(process.env.NOCHA_HOME!, 'jobs'), { recursive: true })
    const { listJobs, jobsToShow } = await import('#/server/jobs.server')
    const { startDay } = await import('#/server/starter.server')
    const { welcomeNeeded } = await import('#/server/welcome.server')
    process.env.JOB_CONFIG = broken
    await expect(listJobs()).rejects.toThrow('it broke')
    await expect(startDay({ parts: ['checkin'], city: '', topic: '' })).rejects.toThrow('it broke')
    expect(fs.readdirSync(path.join(process.env.NOCHA_HOME!, 'jobs'))).toEqual([])
    expect(await welcomeNeeded()).toBe(false)
    expect(await jobsToShow()).toEqual({ jobs: [], errors: { '*': 'it broke' } })
    process.env.JOB_CONFIG = reader
    expect(await listJobs()).toEqual({ jobs: [], errors: {} })
    expect(await welcomeNeeded()).toBe(true)
  })
})
