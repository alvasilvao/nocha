// Daily notes named as Obsidian names them (lib/daily-name.ts; lib/daily.py does the same: tests/test_daily_names.py).
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { dayNamed, dayOfDaily, formatDate, isPeriod, readName, setDailyFormat } from '#/lib/daily-name'
import { isDailyNote, noteSlug } from '#/lib/note-links'
import { noteName, postDay, standingName } from '#/lib/post-title'
import cases from '../../tests/date-formats.json'

describe('a name and its day', () => {
  it('go both ways, in every format', () => {
    for (const [fmt, names] of Object.entries(cases.names))
      names.forEach((name, i) => {
        const day = cases.dates[i].slice(0, 10)
        expect(formatDate(new Date(cases.dates[i]), fmt)).toBe(name)
        expect(readName(name, fmt), name).toBe(day)
        expect(readName(noteSlug(name), fmt, true), noteSlug(name)).toBe(day)
      })
  })

  it('no day for another name', () => {
    for (const [fmt, name] of cases.not_names) expect(readName(name, fmt), `${name} in ${fmt}`).toBeNull()
  })
})

describe('with a format set', () => {
  afterEach(() => setDailyFormat(undefined))

  it('a daily note is known by its name or its address, and reads as its day', () => {
    setDailyFormat('dddd, D MMMM YYYY')
    const id = 'My Days/Thursday, 3 December 2026'
    expect(dayOfDaily(id, 'My Days')).toBe('2026-12-03')
    expect(isDailyNote(noteSlug(id), 'My Days')).toBe(true)
    expect(isDailyNote('Other/Thursday, 3 December 2026', 'My Days')).toBe(false)
    expect(noteName(id)).toBe(noteName('2026-12-03'))
    expect(standingName(id)).toBeNull()
    expect(standingName('My Days/Ideas')).toBe('Ideas')
    expect(postDay({ noteId: id, createdAt: 0 })).toBe('2026-12-03')
  })

  it('one named YYYY-MM-DD still is', () => {
    setDailyFormat('DD-MM-YYYY')
    expect([dayNamed('03-12-2026'), dayNamed('2026-12-03'), dayNamed('12-31-2026')]).toEqual(['2026-12-03', '2026-12-03', null])
  })
})

describe('where a day is', () => {
  afterEach(() => setDailyFormat(undefined))

  it('as lib/daily.py says, by its id and by its address', () => {
    for (const [fmt, own, at, day] of cases.paths as [string, boolean, string, string | null][]) {
      setDailyFormat(fmt)
      const folder = own ? 'My Days' : ''
      const id = own ? `${folder}/${at}` : at
      expect(dayOfDaily(id, folder), `${id} in ${fmt}`).toBe(day)
      expect(dayOfDaily(noteSlug(id), folder), `${noteSlug(id)} in ${fmt}`).toBe(day)
    }
  })

  it('reads as its day in lists, when its own name is only part of it', () => {
    setDailyFormat('YYYY/MM/DD')
    expect(noteName('Log/2026/12/03')).toBe(noteName('2026-12-03'))
    expect(postDay({ noteId: 'Log/2026/12/03', createdAt: 0 })).toBe('2026-12-03')
    expect(standingName('Log/2026/12/03')).toBeNull()
  })

  it('a week’s, month’s, quarter’s or year’s note', () => {
    for (const n of ['2026-W53', '2026-W5', '2026 Week 3', 'W03-2026', '2026-12', '2026-12-December', 'December 2026', '2026-Q4', '2026']) expect(isPeriod(`D/${n}`), n).toBe(true)
    for (const n of ['2026-12-03', 'Ideas', '2026 goals', 'Week plan', '20261203', '2026-12 trip']) expect(isPeriod(`D/${n}`), n).toBe(false)
  })
})

describe('Nocha on a vault with Obsidian’s format', () => {
  const root = process.env.NOCHA_HOME!
  const vault = process.env.NOTES_DIR!
  const d = new Date(2026, 11, 3, 9)
  let periodic: typeof import('#/server/periodic.server')

  // Read once, when the server's modules load: so they load after it's written.
  beforeAll(async () => {
    fs.writeFileSync(path.join(root, 'nocha.toml'), '')
    fs.mkdirSync(path.join(vault, '.obsidian'), { recursive: true })
    fs.writeFileSync(path.join(vault, '.obsidian', 'daily-notes.json'), '{"folder":"Log","format":"DD-MM-YYYY","template":"Extra/Day.md"}')
    fs.mkdirSync(path.join(vault, 'Extra'))
    fs.writeFileSync(path.join(vault, 'Extra', 'Day.md'), '# {{title}}\n')
    periodic = await import('#/server/periodic.server')
  })

  it('writes the day in the note Obsidian would, from its template, and reads it back', () => {
    expect(periodic.ensureDaily(d)).toBe('Log/03-12-2026')
    expect(fs.readFileSync(path.join(vault, 'Log', '03-12-2026.md'), 'utf8')).toBe('# 03-12-2026\n')
    expect(periodic.parseDaily('Log/03-12-2026')?.getMonth()).toBe(11)
    expect(periodic.parseDaily('Extra/03-12-2026')).toBeNull()
  })

  it('goes on in a day already there as YYYY-MM-DD', () => {
    fs.writeFileSync(path.join(vault, 'Log', '2026-12-04.md'), 'mine')
    expect(periodic.ensureDaily(new Date(2026, 11, 4))).toBe('Log/2026-12-04')
  })

  it('shows its days in the Journal’s timeline and on the calendar', async () => {
    const { refresh } = await import('#/server/notes.server')
    refresh({ force: true })
    const { channelPage } = await import('#/server/channels.server')
    const page = channelPage('journal') as { messages: { noteId: string | null }[]; pinned: unknown[] }
    expect(page.messages.map((m) => m.noteId)).toEqual(['Log/03-12-2026', 'Log/2026-12-04'])
    expect(page.pinned).toEqual([])
  })
})
