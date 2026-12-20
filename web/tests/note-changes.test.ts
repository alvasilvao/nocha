// Who changed each note (server/note-changes.server.ts): Nocha's own writes, a writer session's,
// and the rest as `outside`; moves keep a note's history.
import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { NOTES_DIR, createNote, hashOf, refresh, renameNote, saveNote, trashNote } from '#/server/notes.server'
import { asAuthor, changesOf, closeSession, openSession, pruneChanges, summarize } from '#/server/note-changes.server'
import { stmt } from '#/server/db.server'
import { postMessage } from '#/server/messages.server'
import { vault } from './helpers'

const file = (id: string) => path.join(NOTES_DIR, ...id.split('/')) + '.md'
const outside = (id: string, body: string) => {
  fs.mkdirSync(path.dirname(file(id)), { recursive: true })
  fs.writeFileSync(file(id), body)
  refresh({ force: true })
}
const last = (id: string) => changesOf(id, 1)[0]

beforeAll(() => {
  vault({ 'Daily/2026-12-18': '# Friday\n\n## Log\n- 08:00 coffee\n', 'Ideas/Old': 'old idea\n' })
})

describe('who changed a note', () => {
  it('notes already there when tracking starts have no history', () => {
    expect(changesOf('Ideas/Old')).toEqual([])
  })

  it('Nocha’s own edit is mine, with what changed', () => {
    const body = fs.readFileSync(file('Daily/2026-12-18'), 'utf8')
    saveNote('Daily/2026-12-18', body + '- 09:00 walk\n', hashOf(body))
    expect(last('Daily/2026-12-18')).toMatchObject({ author: 'me', summary: 'added 1 line under ## Log' })
  })

  it('a change nobody claimed is outside (Obsidian, git, a script)', () => {
    outside('Ideas/Old', 'old idea\nmore\n')
    expect(last('Ideas/Old')).toMatchObject({ author: 'outside', summary: 'added 1 line' })
  })

  it('a writer session’s changes are its own, in its folders only, while it’s open', () => {
    const id = openSession('daily-review', 'after', [path.join(NOTES_DIR, 'Daily')])
    outside('Daily/2026-12-17', 'organized\n')
    outside('Ideas/New', 'not its folder\n')
    closeSession(id)
    expect(last('Daily/2026-12-17')).toMatchObject({ author: 'daily-review', via: 'after', summary: 'new note' })
    expect(last('Ideas/New')).toMatchObject({ author: 'outside' })
  })

  it('sessions open at once over the same folder: each channel’s notes are its job’s', () => {
    const ch = stmt("INSERT OR IGNORE INTO channels (id, name, icon, label, folder, created_at) VALUES (?, ?, '', ?, ?, 0)")
    ch.run('t-rust', 't-rust', 'Rust', 'Lessons/Rust')
    ch.run('t-yoga', 't-yoga', 'Yoga', 'Lessons/Yoga')
    const study = [path.join(NOTES_DIR, 'Lessons')]
    const rust = openSession('t-rust', 'run', study)
    const yoga = openSession('t-yoga', 'run', study) // started last: it used to get them all
    outside('Lessons/Rust', '## Covered\n- ownership\n')
    outside('Lessons/Rust/2026-12-20', 'lesson\n')
    outside('Lessons/Yoga', '## Covered\n- breath\n')
    outside('Lessons/Shared', 'neither owns it\n')
    closeSession(rust)
    closeSession(yoga)
    expect(last('Lessons/Rust').author).toBe('t-rust')
    expect(last('Lessons/Rust/2026-12-20').author).toBe('t-rust')
    expect(last('Lessons/Yoga').author).toBe('t-yoga')
    expect(last('Lessons/Shared').author).toBe('t-yoga') // no owner: the latest, as before
  })

  it('a job’s post written to its note is the job’s', () => {
    postMessage({ channel: 'football', body: '# Highlights\n\nGoals.', note: '2026-12-18' })
    const note = [...refresh().values()].find((e) => e.id.endsWith('/2026-12-18') && e.id !== 'Daily/2026-12-18')!
    expect(last(note.id)).toMatchObject({ author: 'football', summary: 'new note' })
  })

  it('a rename keeps the history, and is mine; so is a delete', () => {
    createNote('Ideas/Plan', 'a plan\n')
    renameNote('Ideas/Plan', 'Ideas/Big plan')
    const h = changesOf('Ideas/Big plan')
    expect(h.map((c) => c.summary)).toEqual(['moved from Ideas/Plan', 'new note'])
    expect(h.every((c) => c.author === 'me')).toBe(true)
    expect(changesOf('Ideas/Plan')).toEqual([])
    trashNote('Ideas/Big plan')
    expect(last('Ideas/Big plan')).toMatchObject({ author: 'me', summary: 'deleted' })
  })

  it('a move outside Nocha is found too (gone and new, same text)', () => {
    fs.renameSync(file('Ideas/New'), file('Ideas/Moved'))
    refresh({ force: true })
    expect(changesOf('Ideas/Moved').map((c) => c.summary)).toEqual(['moved from Ideas/New', 'new note'])
  })

  it('upkeep Nocha does for itself is Nocha’s', () => {
    asAuthor('nocha', 'nocha', () => createNote('People/Ann', 'Ann\n'))
    expect(last('People/Ann')).toMatchObject({ author: 'nocha' })
  })

  it('history older than a year is dropped, the rest kept', () => {
    const before = changesOf('People/Ann').length
    const old = Date.now() - 400 * 86_400_000
    stmt(`UPDATE note_changes SET at = ? WHERE id = (SELECT MIN(id) FROM note_changes WHERE note_id = 'Ideas/Old')`).run(old)
    const oldOnes = (stmt(`SELECT COUNT(*) AS n FROM note_changes WHERE note_id = 'Ideas/Old'`).get() as { n: number }).n
    pruneChanges()
    expect(changesOf('Ideas/Old')).toHaveLength(oldOnes - 1)
    expect(changesOf('People/Ann')).toHaveLength(before)
  })
})

describe('summaries', () => {
  it('says what changed in a line', () => {
    expect(summarize(null, 'x')).toBe('new note')
    expect(summarize(undefined, 'x')).toBe('changed')
    expect(summarize('a\n', 'a\nb\nc\n')).toBe('added 2 lines')
    expect(summarize('# T\n## To do\n- [ ] a\n', '# T\n## To do\n- [ ] a\n- [ ] b\n')).toBe('added 1 line under ## To do')
    expect(summarize('a\nb\n', 'a\n')).toBe('removed 1 line')
    expect(summarize('## Log\na\n', '## Log\nb\n')).toBe('added 1 line, removed 1 under ## Log')
    expect(summarize('a\n', 'a\n\n')).toBe('changed spacing')
  })
})
