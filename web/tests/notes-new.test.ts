// New in my notes (server/notes-new.server.ts): notes someone else changed since I last saw them, a
// card per run; not my own edits, not posts, not what a post already says, not Archive/; seen when I
// open them or mark their card seen.
import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { NOTES_DIR, hashOf, refresh, renameNote, saveNote } from '#/server/notes.server'
import { setTodoDone } from '#/server/todos.server'
import { closeSession, openSession } from '#/server/note-changes.server'
import { lineDiff, markSeen, plainLine, newNotesSeen, anyNotesNews, listedRuns, newRunCount, newRuns, newSince } from '#/server/notes-new.server'
import { stmt } from '#/server/db.server'
import { postMessage } from '#/server/messages.server'
import { vault } from './helpers'

const file = (id: string) => path.join(NOTES_DIR, ...id.split('/')) + '.md'
const write = (id: string, body: string) => {
  fs.mkdirSync(path.dirname(file(id)), { recursive: true })
  fs.writeFileSync(file(id), body)
  refresh({ force: true })
}
/** Written as if well after any session (a writer session counts 5 s either side of it). */
const writeLater = (id: string, body: string) => {
  fs.mkdirSync(path.dirname(file(id)), { recursive: true })
  fs.writeFileSync(file(id), body)
  const later = new Date(Date.now() + 10 * 60_000)
  fs.utimesSync(file(id), later, later)
  refresh({ force: true })
}
const asJob = (job: string, folder: string, fn: () => void, via: 'after' | 'run' = 'after') => {
  const id = openSession(job, via, [path.join(NOTES_DIR, folder)])
  fn()
  closeSession(id)
}

beforeAll(() => {
  vault({ 'People/Olivia': '## Mentions\n', 'People/Emma': 'Colleague\n', 'Ideas/Trip': 'Berlin\n' })
  newRunCount() // tracking starts: what's there counts as seen
})

describe('new in my notes', () => {
  it('nothing is new to begin with', async () => {
    expect(await newRuns()).toEqual([])
    expect(newRunCount()).toBe(0)
    expect(await listedRuns()).toEqual([])
    expect(anyNotesNews()).toBe(false)
  })

  it('a job’s change is new, with who and the lines it added', async () => {
    asJob('daily-review', 'People', () => write('People/Olivia', 'My daughter\n\n## Mentions\n- [[Daily/2026-12-18]] her weight\n'))
    const [r] = await newRuns()
    expect(r).toMatchObject({ who: 'daily-review', how: 'after its run' })
    expect(r.notes).toMatchObject([{ id: 'People/Olivia', added: ['My daughter', '- 2026-12-18 her weight'], removed: 0 }])
    expect(newRunCount()).toBe(1)
  })

  it('an edit outside Nocha is new too; my own edit in Nocha isn’t', async () => {
    write('Ideas/Trip', 'Berlin\nHamburg\n')
    const body = fs.readFileSync(file('People/Emma'), 'utf8')
    saveNote('People/Emma', body + 'Got promoted\n', hashOf(body))
    const runs = await newRuns()
    expect(runs.map((r) => r.who).sort()).toEqual(['Outside Nocha', 'daily-review'])
    expect(runs.flatMap((r) => r.notes.map((n) => n.id))).not.toContain('People/Emma')
  })

  it('seen (opened, or its card marked read): not new any more, until someone changes it again', async () => {
    markSeen(['People/Olivia', 'Ideas/Trip'])
    expect(await newRuns()).toEqual([])
    asJob('daily-review', 'People', () => write('People/Olivia', 'My daughter\n\n## Mentions\n- [[Daily/2026-12-18]] her weight\n- [[Daily/2026-12-19]] walked\n'))
    expect((await newSince('People/Olivia'))?.added).toEqual(['- 2026-12-19 walked'])
  })

  it('my edit after a job’s counts as seen: I wrote the latest version', async () => {
    const body = fs.readFileSync(file('People/Olivia'), 'utf8')
    saveNote('People/Olivia', body + '- note to self\n', hashOf(body), undefined, true)
    expect(await newSince('People/Olivia')).toBeNull()
  })

  it('a to-do ticked, or a note it links to renamed, doesn’t make a job’s change seen', async () => {
    write('Ideas/Old', 'x\n')
    write('Ideas/List', '- [ ] buy milk\n[[Ideas/Old]]\n')
    markSeen(['Ideas/List'])
    asJob('daily-review', 'Ideas', () => write('Ideas/List', '- [ ] buy milk\n[[Ideas/Old]]\nfrom the job\n'))
    setTodoDone('Ideas/List', 0, '- [ ] buy milk', true)
    expect((await newSince('Ideas/List'))?.added).toContain('from the job')
    renameNote('Ideas/Old', 'Ideas/Journey')
    expect((await newSince('Ideas/List'))?.added).toContain('from the job')
    // Seen before: my own tick isn't news.
    markSeen(['Ideas/List'])
    setTodoDone('Ideas/List', 0, fs.readFileSync(file('Ideas/List'), 'utf8').split('\n')[0], false)
    expect(await newSince('Ideas/List')).toBeNull()
    markSeen(newNotesSeen())
  })

  it('a post’s note is left out: its channel shows it', async () => {
    postMessage({ channel: 'cycling', body: '# Races\n\nToday.', note: '2026-12-18' })
    const note = [...refresh().values()].find((e) => e.id.endsWith('/2026-12-18'))!
    expect(await newSince(note.id)).toBeNull()
  })
})

describe('a card per run, nothing twice', () => {
  beforeAll(() => {
    markSeen(newNotesSeen())
    stmt("INSERT OR IGNORE INTO channels (id, name, icon, label, folder, created_at) VALUES ('n-rust', 'n-rust', '🦀', 'Rust', 'Course/Rust', 0)").run()
  })

  it('one run’s notes in several folders are one card', async () => {
    asJob('daily-review', '', () => {
      write('People/Emma', 'Colleague\nGot promoted\nMoved teams\n')
      write('Places/Bologna', '## Mentions\n- trip\n')
    })
    const runs = await newRuns()
    expect(runs).toHaveLength(1)
    expect(runs[0].notes.map((n) => n.id).sort()).toEqual(['People/Emma', 'Places/Bologna'])
    expect(newRunCount()).toBe(1)
    markSeen(newNotesSeen())
  })

  it('a job’s own topic note, updated with its post, is the post’s: not here', async () => {
    asJob('n-rust', 'Course', () => {
      postMessage({ channel: 'n-rust', body: '# Lifetimes\n\nToday’s lesson.', note: '2026-12-20' })
      write('Course/Rust', '## Covered\n- [[Course/Rust/2026-12-20|Lifetimes]]\n## Notes on me\n- likes examples\n')
    }, 'run')
    expect(await newRuns()).toEqual([])
    expect(newRunCount()).toBe(0)
  })

  it('its topic note changed by someone else, or with no post of its, is news', async () => {
    writeLater('Course/Rust', '## Covered\n- [[Course/Rust/2026-12-20|Lifetimes]]\n## Notes on me\n- likes examples\n- and diagrams\n')
    expect((await newRuns()).map((r) => r.who)).toEqual(['Outside Nocha'])
    markSeen(newNotesSeen())
    // A job writing outside its channel, as if a study job touched People/: news even right after its post.
    asJob('n-rust', '', () => write('People/Emma', 'Colleague\nLearning Rust\n'), 'run')
    expect((await newRuns()).flatMap((r) => r.notes.map((n) => n.id))).toEqual(['People/Emma'])
    markSeen(newNotesSeen())
  })

  it('Archive/ copies are left out', async () => {
    asJob('daily-review', 'Archive', () => write('Archive/Daily/2026-12-19 (original)', 'as I wrote it\n'))
    expect(await newRuns()).toEqual([])
  })
  it('the note’s page leaves out what the list does', async () => {
    expect(await newSince('Archive/Daily/2026-12-19 (original)')).toBeNull()
    asJob('n-rust', 'Course', () => {
      postMessage({ channel: 'n-rust', body: '# Traits\n\nToday’s lesson.', note: '2026-12-21' })
      write('Course/Rust', '## Covered\n- Lifetimes\n- Traits\n')
    }, 'run')
    expect(await newSince('Course/Rust')).toBeNull()
  })
})

describe('seen as shown', () => {
  beforeAll(() => markSeen(newNotesSeen()))

  it('a card marked seen after the note changed again: still new', async () => {
    asJob('daily-review', 'People', () => write('People/Emma', 'Colleague\nOn leave\n'))
    const [card] = await newRuns()
    const shown = card.notes.map((n) => ({ id: n.id, hash: n.hash }))
    asJob('daily-review', 'People', () => write('People/Emma', 'Colleague\nOn leave\nBack in March\n'))
    markSeen(shown)
    expect((await newSince('People/Emma'))?.added).toEqual(['On leave', 'Back in March'])
    markSeen((await newRuns()).flatMap((r) => r.notes.map((n) => ({ id: n.id, hash: n.hash }))))
    expect(await newSince('People/Emma')).toBeNull()
  })

  it('Mark all read sent late: what changed after it was asked for stays new', async () => {
    const asked = Date.now()
    await new Promise((r) => setTimeout(r, 5))
    write('Ideas/Trip', 'Berlin\nHamburg\nMunich\n')
    expect(newNotesSeen(asked)).toEqual([])
    expect(newNotesSeen().map((n) => (typeof n === 'string' ? n : n.id))).toEqual(['Ideas/Trip'])
    markSeen(newNotesSeen())
  })

  it('posts and notes back as I saw them are dropped from the next count', async () => {
    postMessage({ channel: 'cycling', body: '# Climb\n\nHard.', note: '2026-12-22' })
    const before = fs.readFileSync(file('Ideas/Trip'), 'utf8')
    write('Ideas/Trip', before + 'Leipzig\n')
    write('Ideas/Trip', before)
    await new Promise((r) => setTimeout(r, 5)) // the count's look comes after the change, as it would
    newRunCount()
    const left = stmt(
      `SELECT DISTINCT c.note_id FROM note_changes c LEFT JOIN note_seen s ON s.note_id = c.note_id
       WHERE c.author != 'me' AND c.at >= COALESCE(s.seen_at, 0)`,
      true,
    ).all() as string[]
    expect(left.filter((id) => id === 'Ideas/Trip' || id.endsWith('/2026-12-22'))).toEqual([])
  })
})

describe('line diff', () => {
  it('shows links as they read', () => {
    expect(plainLine('- [[Daily/2026-12-18]] at [[Places/Ellery|Ellery]], [[Topics/Swim#Kids]]')).toBe('- 2026-12-18 at Ellery, Swim')
  })

  it('counts repeated lines, ignores blank ones', () => {
    expect(lineDiff('a\nb\n', 'a\nb\nb\n\nc\n')).toEqual({ added: ['b', 'c'], removed: 0 })
    expect(lineDiff('a\nb\n', 'a\n')).toEqual({ added: [], removed: 1 })
  })
})

describe('the list: runs seen and not', () => {
  it('a run stays once seen; one note’s later run is unseen by itself', async () => {
    markSeen(newNotesSeen())
    asJob('daily-review', '', () => {
      write('List/One', 'a\n')
      write('List/Two', 'b\n')
    })
    const mine = async () => (await listedRuns()).map((r) => ({ ...r, notes: r.notes.filter((n) => n.id.startsWith('List/')) })).filter((r) => r.notes.length)
    const state = async () => (await mine()).map((r) => [r.who, Object.fromEntries(r.notes.map((n) => [n.id, n.unseen]))])
    expect(await state()).toEqual([['daily-review', { 'List/One': true, 'List/Two': true }]])
    markSeen(['List/One'])
    expect(await state()).toEqual([['daily-review', { 'List/One': false, 'List/Two': true }]])
    markSeen(['List/Two'])
    writeLater('List/One', 'a\nc\n')
    expect(await state()).toEqual([
      ['Outside Nocha', { 'List/One': true }],
      ['daily-review', { 'List/One': false, 'List/Two': false }],
    ])
    expect(anyNotesNews()).toBe(true)
  })

  it('leaves out what the cards do: posts, Archive/, what a post says', async () => {
    const ids = (await listedRuns()).flatMap((r) => r.notes.map((n) => n.id))
    expect(ids.filter((id) => id.startsWith('Archive/') || id.endsWith('/2026-12-20'))).toEqual([])
  })

  it('goes back 30 days, further for what’s unseen', async () => {
    const later = Date.now() + 40 * 86_400_000
    const left = (await listedRuns(later)).flatMap((r) => r.notes)
    expect(left.map((n) => n.id)).toContain('List/One')
    expect(left.every((n) => n.unseen)).toBe(true)
    markSeen(newNotesSeen())
    expect(await listedRuns(later)).toEqual([])
  })
})

describe('what a run did', () => {
  it('says it in a sentence, shows before and after, and leaves properties quiet', async () => {
    write('People/Ada', '---\naliases: []\n---\nPlays the cello\n')
    write('Topics/Tea', 'We drink green tea in the morning\n')
    markSeen(newNotesSeen())
    asJob('tidier', '', () => {
      write('People/Ada', '---\naliases: [A]\n---\nPlays the cello\n')
      // A historical date keeps the year in the rendered link across New Year.
      write('People/Bo', '---\naliases: []\n---\n## Mentions\n- [[Daily/2020-12-18]] called\n')
      write('Topics/Tea', 'We drink black tea in the morning\n')
    })
    const [r] = await newRuns()
    expect(r.says).toBe('Created Bo, and edited Tea')
    const by = Object.fromEntries(r.notes.map((n) => [n.title, n]))
    expect(by.Ada).toMatchObject({ did: 'quiet', diff: [] })
    expect(by.Bo.words).toMatch(/^New person, mentioned in Fri 18 Dec/)
    expect(by.Bo.diff).toEqual([{ under: 'Mentions', lines: [{ now: [{ t: 'Fri 18 Dec 2020 called' }] }] }])
    expect(by.Tea.words).toBe('Reworded 1 line')
    expect(by.Tea.diff[0].lines[0].now).toEqual([{ t: 'We drink ' }, { t: 'black ', hot: true }, { t: 'tea in the morning' }])
    markSeen(newNotesSeen())
    expect((await listedRuns())[0].says).toBe('Created Bo, and edited Tea')
  })
})
