// Slash commands (lib/commands.ts): what's typed, the menu, /remind's times, and /run (server/commands.server.ts).
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseCommand, parseWhen, suggestions } from '#/lib/commands'
import { runJob } from '#/server/commands.server'
import { clearJobsCache } from '#/server/jobs.server'
import { ROOT } from '#/server/db.server'

const everywhere = { thread: true, runner: true }
const box = { thread: false, runner: false }

describe('commands', () => {
  it('reads /name and what follows', () => {
    expect(parseCommand('/todo  buy milk ', everywhere)).toMatchObject({ command: { name: 'todo' }, arg: 'buy milk' })
    expect(parseCommand('/HELP', everywhere)?.command.name).toBe('help')
    expect(parseCommand('not /todo', everywhere)).toBeNull()
    expect(parseCommand('/nope x', everywhere)).toBeNull()
  })

  it('leaves out what doesn’t fit here', () => {
    expect(parseCommand('/remind 2h', box)).toBeNull()
    expect(parseCommand('/run football', box)).toBeNull()
    expect(suggestions('/', box).map((c) => c.name)).toEqual(['todo', 'note', 'help'])
    expect(suggestions('/r', everywhere).map((c) => c.name)).toEqual(['remind', 'run'])
    expect(suggestions('/todo ', everywhere)).toEqual([])
  })
})

describe('parseWhen', () => {
  const now = new Date(2026, 11, 18, 15, 0) // a Friday
  const t = (...a: number[]) => new Date(a[0], a[1], a[2], a[3], a[4] ?? 0).getTime()

  it('reads spans', () => {
    expect(parseWhen('30m', now)).toBe(now.getTime() + 30 * 60_000)
    expect(parseWhen('in 2 hours', now)).toBe(now.getTime() + 2 * 3_600_000)
    expect(parseWhen('1d', now)).toBe(now.getTime() + 86_400_000)
  })

  it('reads times and days', () => {
    expect(parseWhen('18:00', now)).toBe(t(2026, 11, 18, 18))
    expect(parseWhen('9am', now)).toBe(t(2026, 11, 19, 9))
    expect(parseWhen('tonight', now)).toBe(t(2026, 11, 18, 18))
    expect(parseWhen('tomorrow', now)).toBe(t(2026, 11, 19, 8))
    expect(parseWhen('tomorrow 9:30', now)).toBe(t(2026, 11, 19, 9, 30))
    expect(parseWhen('mon', now)).toBe(t(2026, 11, 21, 8))
    expect(parseWhen('friday 14:00', now)).toBe(t(2026, 11, 25, 14))
    expect(parseWhen('next week', now)).toBe(t(2026, 11, 21, 8))
  })

  it('says null for what it can’t read', () => {
    expect(parseWhen('', now)).toBeNull()
    expect(parseWhen('soonish', now)).toBeNull()
    expect(parseWhen('25:00', now)).toBeNull()
    expect(parseWhen('tonight', new Date(2026, 11, 18, 19))).toBeNull()
  })
})

describe('/run', () => {
  const dir = path.join(ROOT, 'jobs', 'weather')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'prompt.md'), 'Weather.')
  fs.writeFileSync(path.join(dir, 'job.toml'), ['label = "Weather"', 'icon = "🌦"', 'schedule = ["07:00"]', '[rules]', 'read = ["job"]', 'write = ["job:data"]'].join('\n'))
  clearJobsCache()

  it('starts the job, found by name or label', async () => {
    const started: string[] = []
    const start = async (u: string) => void started.push(u)
    expect(await runJob('weather', start)).toMatchObject({ name: 'weather' })
    await runJob('#Weather', start)
    expect(started).toEqual(['weather', 'weather'])
  })

  it('refuses anything else', async () => {
    const start = async () => {
      throw new Error('must not start')
    }
    await expect(runJob('nocha', start)).rejects.toThrow(/No job called/)
    await expect(runJob('', start)).rejects.toThrow(/Which job/)
  })
})
