import fs from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { changesOf } from '#/server/note-changes.server'
import { fileOf, hashOf, readNoteFile, refresh, saveNote } from '#/server/notes.server'
import { markSeen, newSince } from '#/server/notes-new.server'
import { dailyId } from '#/server/periodic.server'
import { saveSettings } from '#/server/settings.server'
import { IDLE_MS, tidyIdle, touchNote } from '#/server/tidy-todos.server'
import { mergeEdit, textEnd, tidyTodos } from '#/lib/tidy-todos'
import { read, vault } from './helpers'

const lines = (...l: string[]) => l.join('\n') + '\n'

describe('to-dos at the bottom of a note', () => {
  it('moves open and done ones under their headings, the text left as it was', () => {
    const messy = lines('- [x] star notes ✅ 2026-12-24', '', '## To do', '- [ ] decide 📅 2026-12-31', '- [x] share sheet', '- ', '', '> a quote', '> — [Tutor](/messages/1)', '- [x] dates', '- 15:30 Christmas', '- [ ] tag an agent')
    const tidy = lines('> a quote', '> — [Tutor](/messages/1)', '- 15:30 Christmas', '', '## To do', '- [ ] decide 📅 2026-12-31', '- [ ] tag an agent', '', '## Done', '- [x] star notes ✅ 2026-12-24', '- [x] share sheet', '- [x] dates')
    expect(tidyTodos(messy)).toBe(tidy)
    expect(tidyTodos(tidyTodos(messy))).toBe(tidyTodos(messy))
    expect(tidyTodos(tidy)).toBe(tidy)
  })

  it('puts open to-dos with a day first, soonest on top, with what’s under them; done ones stay in order', () => {
    const body = lines('hi', '', '## To do', '- [ ] some day', '- [ ] gift 📅 2027-01-05 13:30-14:00', '- [ ] all day 📅 2026-12-25', '  - part', '- [ ] laundry 📅 2026-12-25 09:00', '- [ ] other', '', '## Done', '- [x] b 📅 2026-12-23', '- [x] a 📅 2026-12-22')
    const sorted = lines('hi', '', '## To do', '- [ ] laundry 📅 2026-12-25 09:00', '- [ ] all day 📅 2026-12-25', '  - part', '- [ ] gift 📅 2027-01-05 13:30-14:00', '- [ ] some day', '- [ ] other', '', '## Done', '- [x] b 📅 2026-12-23', '- [x] a 📅 2026-12-22')
    expect(tidyTodos(body)).toBe(sorted)
    expect(tidyTodos(sorted)).toBe(sorted)
  })

  it('takes what’s indented under a to-do with it', () => {
    expect(tidyTodos('- [ ] a\n  - [x] part\n\n  more\n- [x] b\n  ```\nx\n  ```\ntext\n')).toBe(
      lines('text', '', '## To do', '- [ ] a', '  - [x] part', '', '  more', '', '## Done', '- [x] b', '  ```', 'x', '  ```'),
    )
  })

  it('sends text and late to-dos typed under Done back where they go', () => {
    const body = lines('- 09:00 up', '', '## To do', '- [x] a', '', '## Done', '- [x] b', '- 10:00 coffee', '- [ ] c')
    expect(tidyTodos(body)).toBe(lines('- 09:00 up', '- 10:00 coffee', '', '## To do', '- [ ] c', '', '## Done', '- [x] a', '- [x] b'))
  })

  it('leaves checklists, quotes, code and nested items alone, and a note with no to-dos', () => {
    for (const same of ['- ( ) milk\n- (x) eggs\n', '> - [ ] quoted\n', '```\n- [ ] code\n```\n', '- list\n  - [ ] nested\n', '## Done\nThe report, at last.\n', '', '- [ ] \n'])
      expect(tidyTodos(same)).toBe(same)
  })

  it('keeps a Done of my own with text in it', () => {
    expect(tidyTodos('## Done\nThe report.\n- [x] a\n\n## Done\nMore.\n')).toContain('More.')
    expect(tidyTodos('- [ ] a\n## Done\nThe report.\n')).toBe(lines('', '## Done', 'The report.', '', '## To do', '- [ ] a').slice(1))
  })

  it('never runs two paragraphs together, nor makes a heading of one', () => {
    expect(tidyTodos('one\n- [ ] a\ntwo\n')).toBe(lines('one', '', 'two', '', '## To do', '- [ ] a'))
    expect(tidyTodos('one\n- [ ] a\n---\ntwo\n')).toBe(lines('one', '', '---', 'two', '', '## To do', '- [ ] a'))
    expect(tidyTodos('one\n\n- [ ] a\n\ntwo\n')).toBe(lines('one', '', 'two', '', '## To do', '- [ ] a'))
  })

  it('keeps the frontmatter on top, and gives up on a code block left open', () => {
    expect(tidyTodos('---\na: 1\n---\n- [ ] a\nhi\n')).toBe(lines('---', 'a: 1', '---', 'hi', '', '## To do', '- [ ] a'))
    const open = '- [ ] a\n```\nhalf\n'
    expect(tidyTodos(open)).toBe(open)
  })

  it('doesn’t rewrite a note for its blank lines', () => {
    const tight = 'hi\n## To do\n- [ ] a\n## Done\n- [x] b'
    expect(tidyTodos(tight)).toBe(tight)
  })
})

describe('where writing goes on', () => {
  it('is the end of the text, over the to-dos', () => {
    const at = (b: string) => b.slice(0, textEnd(b))
    expect(at('---\na: 1\n---\nhi\n- 10:00 x\n\n## To do\n- [ ] a\n\n## Done\n- [x] b\n')).toBe('---\na: 1\n---\nhi\n- 10:00 x')
    expect(at(tidyTodos('- [ ] a\n'))).toBe('')
    expect(tidyTodos('- [ ] a\n')[0]).toBe('\n') // a line to write on
  })
  it('is the note’s end otherwise', () => {
    for (const b of ['', 'hi\n', 'hi\n- [ ] a\n', '## To do\n- [ ] a\n', '## To do\n- [ ] a\n\nafter\n']) expect(textEnd(b), b).toBe(b.length)
  })
})

describe('an edit made while the note was tidied', () => {
  const base = lines('- [ ] a', '- 09:00 up')
  it('wins as typed; other changes are merged as ever', () => {
    const mine = lines('- [ ] a and b', '- 09:00 up', '- 10:00 x')
    expect(mergeEdit(base, mine, tidyTodos(base))).toEqual({ text: mine })
    expect(mergeEdit('a\nb\n', 'a\nb\nc\n', 'z\na\nb\n')).toEqual({ text: 'z\na\nb\nc\n' })
    vault({ 'Daily/2026-12-24': tidyTodos(base) })
    expect(saveNote('Daily/2026-12-24', mine, hashOf(base), base).body).toBe(mine)
  })
})

describe('once a daily note is left alone', () => {
  const now = Date.now()
  const today = dailyId(new Date(now))
  const old = 'Daily/2026-01-02'
  const messy = '- [ ] a\nhi\n'
  const age = (id: string, ms: number) => {
    fs.utimesSync(fileOf(id), (now - ms) / 1000, (now - ms) / 1000)
    refresh({ force: true })
  }
  afterEach(() => saveSettings({ tidyTodos: 'off' }))

  // First here: no choice is stored yet.
  it('is on unless turned off', () => {
    vault({ [today]: messy })
    age(today, IDLE_MS + 1000)
    expect(tidyIdle(now)).toEqual([today])
    expect(read(today)).toBe(tidyTodos(messy))
    saveSettings({ tidyTodos: 'off' })
    vault({ [today]: messy })
    age(today, IDLE_MS + 1000)
    expect(tidyIdle(now)).toEqual([])
    expect(read(today)).toBe(messy)
  })

  it('waits for the last change, and for whoever is in it', () => {
    saveSettings({ tidyTodos: 'on' })
    vault({ [today]: messy })
    age(today, IDLE_MS - 5000)
    expect(tidyIdle(now)).toEqual([])
    age(today, IDLE_MS + 1000)
    touchNote(today, now - 1000)
    expect(tidyIdle(now)).toEqual([])
    expect(tidyIdle(now + IDLE_MS)).toEqual([today])
    expect(readNoteFile(today)).toBe(tidyTodos(messy))
    expect(tidyIdle(now + 3 * IDLE_MS)).toEqual([]) // nothing left to move
  })

  it('only daily notes, and past days only when just changed', () => {
    saveSettings({ tidyTodos: 'on' })
    vault({ [old]: messy, 'Projects/Plan': messy })
    age(old, 2 * 60 * 60_000)
    age('Projects/Plan', IDLE_MS + 1000)
    expect(tidyIdle(now)).toEqual([])
    age(old, IDLE_MS + 1000)
    expect(tidyIdle(now)).toEqual([old])
  })

  it('is Nocha’s change, and no news', async () => {
    saveSettings({ tidyTodos: 'on' })
    vault({ [today]: 'first\n' })
    await newSince(today)
    vault({ [today]: messy })
    age(today, IDLE_MS + 1000)
    await new Promise((r) => setTimeout(r, 100)) // seen after that change, not in the same moment
    markSeen([{ id: today, hash: hashOf(messy) }])
    expect(tidyIdle(now)).toEqual([today])
    refresh({ force: true })
    expect(changesOf(today)[0]).toMatchObject({ author: 'nocha', via: 'tidy' })
    expect(await newSince(today)).toBeNull()
  })
})
