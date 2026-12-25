// A channel's About panel: its jobs as lib/jobs.py reads them (job.toml: named after the channel, or
// replying under its notes), and their rules in plain words. No timers in tests:
// the schedule's times only.
import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { channelAbout, channelWorkers, describeRules } from '#/server/channel-about.server'
import { clearJobsCache } from '#/server/jobs.server'
import { ROOT, stmt } from '#/server/db.server'
import { NOTES_DIR } from '#/server/notes.server'

function job(name: string, files: Record<string, string>) {
  const dir = path.join(ROOT, 'jobs', name)
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true })
    fs.writeFileSync(path.join(dir, f), text)
  }
  return dir
}

const settings = (allow: string[], deny: string[] = []) => JSON.stringify({ permissions: { allow, deny } })

beforeAll(() => {
  // Assistant, these jobs' agent, may let them do all of this (lib/jobs.py: a job past its agent's limits isn't read).
  fs.mkdirSync(path.join(ROOT, 'agents', 'assistant'), { recursive: true })
  fs.writeFileSync(
    path.join(ROOT, 'agents', 'assistant', 'limits.toml'),
    'web = true\nagents = true\nshell = true\nread = ["job", "notes"]\nwrite = ["job", "notes"]\ncommands = ["video-search"]\n',
  )
  const now = Date.now()
  for (const [id, folder] of [
    ['football', 'Jobs/Football'],
    ['daily', 'Daily'],
    ['dm-assistant', 'DMs/Assistant'],
    ['folder:Trips', 'Trips'],
  ])
    stmt(`INSERT OR IGNORE INTO channels (id, name, icon, label, folder, created_at) VALUES (?, ?, '#', ?, ?, ?)`).run(id, id, id, folder, now)
  job('football', {
    'prompt.md': 'Find highlights.',
    'job.toml': [
      'label = "Football"',
      'icon = "⚽"',
      '# when',
      'schedule = ["07:00"]',
      '[rules]',
      'web = true',
      'read = ["job"]',
      'write = ["job:data"]',
      'commands = ["video-search"]',
    ].join('\n'),
  })
  job('daily-review', {
    'prompt.md': 'Organize it.',
    'job.toml': ['label = "Daily review"', 'schedule = ["02:00"]', 'post = { thread = "daily", under = "Daily/{date}" }', '[rules]', 'read = ["job"]', 'write = ["job:data"]'].join('\n'),
  })
  job('cycling', {
    'prompt.md': 'Races.',
    'job.toml': [
      'label = "Cycling"',
      'icon = "🚴"',
      'schedule = ["22:00"]',
      'post = "channel"',
      '[rules]',
      'web = true',
      'agents = true',
      'shell = true',
      'read = ["job", "notes:Study"]',
      'write = ["job:data", "notes:Study"]',
      'commands = []',
    ].join('\n'),
  })
  stmt(`INSERT OR IGNORE INTO channels (id, name, icon, label, folder, created_at) VALUES ('cycling', 'cycling', '🚴', 'Cycling', 'Jobs/Cycling', ?)`).run(now)
  // A job made from a template: its prompt is a copy, its own.
  job('study-yoga', {
    'job.toml': ['label = "Yoga"', 'icon = "🧘"', 'schedule = ["06:20"]', 'template = "study"', '[rules]', 'write = ["job:data"]'].join('\n'),
    'prompt.md': 'Teach yoga.',
    'instructions.md': '<!-- mine -->\n- Short lessons.\n',
  })
  stmt(`INSERT OR IGNORE INTO channels (id, name, icon, label, folder, created_at) VALUES ('study-yoga', 'yoga', '🧘', 'Yoga', 'Study/Yoga', ?)`).run(now)
  clearJobsCache()
  fs.mkdirSync(path.join(NOTES_DIR, '.claude'), { recursive: true })
  fs.writeFileSync(
    path.join(NOTES_DIR, '.claude', 'settings.json'),
    settings(['Read(./**)', 'Edit(./**)', 'Bash(/opt/ops/bin/note:*)', 'WebFetch'], ['Edit(./Jobs/**)', 'Edit(./**/.channel)']),
  )
})

describe('describeRules', () => {
  it('says a job’s lists in plain words, inside the job and in the notes', () => {
    const dir = path.join(ROOT, 'jobs', 'x')
    expect(
      describeRules(
        ['WebSearch', 'Read(./**)', `Read(/${NOTES_DIR}/**)`, 'Glob', 'Edit(./data/**)', `Edit(/${NOTES_DIR}/Study/**)`, 'Bash(cargo test:*)', 'Bash(/a/bin/note --day:*)'],
        [],
        dir,
      ),
    ).toEqual({
      web: true,
      reads: ['its folder', 'your notes'],
      writes: ['data/', 'notes: Study/'],
      except: [],
      commands: ['cargo test', 'note --day'],
    })
  })

  it('reads the vault’s own rules as "your notes", with what they keep out', () => {
    expect(describeRules(['Read(./**)', 'Edit(./**)'], ['Edit(./Jobs/**)', 'Edit(./**/.channel)'], NOTES_DIR)).toMatchObject({
      reads: ['your notes'],
      writes: ['your notes'],
      except: ['Jobs/', 'any .channel'],
    })
  })
})

describe('channelAbout', () => {
  it('a job.toml job: its rules in plain words, enforced', async () => {
    const about = await channelAbout('cycling')
    expect(about?.jobs).toMatchObject([
      {
        job: 'cycling',
        label: '🚴 Cycling',
        how: 'posts',
        replyFiles: ['prompt.md', 'job.toml'],
        timer: { when: ['22:00'] },
        runRules: { web: true, agents: true, anyCommand: true, reads: ['its folder', 'notes: Study/'], writes: ['data/', 'notes: Study/'] },
      },
    ])
  })

  it('a job’s channel: the job posts there, with only the commands it names', async () => {
    const about = await channelAbout('football')
    expect(about?.kind).toBe('jobs')
    expect(about?.jobs).toMatchObject([
      {
        job: 'football',
        label: '⚽ Football',
        how: 'posts',
        runRules: { web: true, anyCommand: false, commands: ['video-search'], writes: ['data/'] },
        replyFiles: ['prompt.md', 'job.toml'],
        timer: { when: ['07:00'] },
      },
    ])
  })

  it('a folder without a job.toml is not a job', async () => {
    job('half-made', { 'prompt.md': 'Nothing else yet.' })
    clearJobsCache()
    expect((await channelAbout('football'))?.jobs.map((j) => j.job)).toEqual(['football'])
  })

  it('the Journal: a job that replies under its notes, and what any conversation may do in the notes', async () => {
    const about = await channelAbout('daily')
    expect(about?.jobs).toMatchObject([{ job: 'daily-review', how: 'thread', under: 'Daily/{date}', runRules: { writes: ['data/'] } }])
    expect(about?.vaultRules).toMatchObject({ web: true, writes: ['your notes'], except: ['Jobs/', 'any .channel'], commands: ['note'] })
  })

  it('a job made from a template: replies change its prompt, instructions.md and schedule', async () => {
    const about = await channelAbout('study-yoga')
    expect(about?.jobs).toMatchObject([{ job: 'study-yoga', how: 'posts', replyFiles: ['prompt.md', 'instructions.md', 'job.toml'] }])
  })

  it('a DM is the agent; a tagged folder is just notes; an unknown channel is null', async () => {
    expect((await channelAbout('dm-assistant'))?.kind).toBe('agent')
    expect(await channelAbout('folder:Trips')).toMatchObject({ kind: 'notes', jobs: [] })
    expect(await channelAbout('nope')).toBeNull()
  })
})

it('every channel’s workers: its jobs and their agents; a DM’s agent; none for just notes', async () => {
  const all = await channelWorkers()
  const assistant = expect.objectContaining({ id: 'assistant' })
  expect(all.football).toEqual({ agents: [assistant], jobs: [{ name: 'football', label: 'Football', icon: '⚽' }] })
  expect(all.daily).toMatchObject({ agents: [assistant], jobs: [{ name: 'daily-review' }] })
  expect(all['dm-assistant']).toEqual({ agents: [assistant], jobs: [] })
  expect(all['folder:Trips']).toBeUndefined()
})
