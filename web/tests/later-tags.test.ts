// #later on a link's line in the Journal puts it on Read later (server/later-tags.server.ts).
import fs from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '#/server/db.server'
import { isToRead, noteSaved, removeLink, saveLink, setDone } from '#/server/later.server'
import { QUIET_MS, syncLaterTags, taggedLinks } from '#/server/later-tags.server'
import { asAuthor } from '#/server/note-changes.server'
import { NOTES_DIR, appendNote, fileOf, hashOf, markChanged, readNoteFile, refresh, saveNote, trashNote } from '#/server/notes.server'
import { dailyId } from '#/server/periodic.server'

const day = (back: number) => dailyId(new Date(Date.now() - back * 86_400_000))
const today = day(0)
const A = 'https://example.com/a'
const line = `- [A page](${A}) #later`
const added: string[] = []
/** As saveLink, without fetching anything. */
const add = (url: string, title: string) => {
  added.push(url)
  saveLink(url, title, async () => null, async () => null, { inNote: true })
}
const sync = () => syncLaterTags(Date.now(), 0, add)
const write = (id: string, body: string) => {
  const was = readNoteFile(id)
  if (was === null) appendNote(id, body)
  else saveNote(id, body, hashOf(was))
}

beforeEach(() => {
  fs.rmSync(path.join(NOTES_DIR, 'Daily'), { recursive: true, force: true })
  markChanged()
  refresh({ force: true })
  db.exec("DELETE FROM saved; DELETE FROM later_tags; DELETE FROM settings WHERE key = 'later_tags_at'")
  added.length = 0
  sync()
})

describe('taggedLinks', () => {
  it('takes the links of a tagged line, and no others', () => {
    const body = `${line}\n- https://example.com/b #Later\n- https://example.com/c\n- https://example.com/d #laterish\n- \`https://example.com/e #later\`\n- https://example.com/#later\n    - https://example.com/f #later`
    expect([...taggedLinks(body).keys()]).toEqual([A, 'https://example.com/b', 'https://example.com/f'])
  })
})

describe('#later in the Journal', () => {
  it('puts the link on Read later once, with no second line in the note', () => {
    write(today, line)
    sync()
    sync()
    expect(added).toEqual([A])
    expect(isToRead(A)).toBe(true)
    expect(readNoteFile(today)).not.toContain('📖')
  })

  it('is on the line saving a link writes: the tag out takes it off, and saved again it stays', async () => {
    const put = () => saveLink(A, 'A page', async () => null, async () => null, { inNote: true })
    put()
    await noteSaved(A, Promise.resolve())
    sync()
    expect(added).toEqual([])
    expect(isToRead(A)).toBe(true)
    write(today, readNoteFile(today)!.replace(' #later', ''))
    sync()
    expect(isToRead(A)).toBe(false)

    write(today, 'nothing')
    put()
    await noteSaved(A, Promise.resolve())
    sync()
    removeLink(A)
    put() // its line is still to come
    sync()
    expect(isToRead(A)).toBe(true)
  })

  it('waits until the note is left alone', () => {
    write(today, line)
    syncLaterTags(Date.now(), QUIET_MS, add)
    expect(added).toEqual([])
    syncLaterTags(Date.now() + QUIET_MS + 1000, QUIET_MS, add)
    expect(added).toEqual([A])
  })

  it('takes it off with the tag, but not one read, nor one saved before', () => {
    write(today, line)
    sync()
    write(today, `- [A page](${A})`)
    sync()
    expect(isToRead(A)).toBe(false)
    expect(db.prepare('SELECT COUNT(*) FROM saved').pluck().get()).toBe(0)

    write(today, line)
    sync()
    setDone(db.prepare('SELECT id FROM saved').pluck().get() as number, true)
    write(today, `${line}\nmore`)
    sync()
    expect(isToRead(A)).toBe(false) // read stays read
    write(today, 'nothing')
    sync()
    expect(db.prepare('SELECT COUNT(*) FROM saved').pluck().get()).toBe(1)

    const own = 'https://example.com/own'
    saveLink(own, '', async () => null, async () => null, { inNote: true })
    write(today, `- ${own} #later`)
    sync()
    write(today, 'nothing')
    sync()
    expect(isToRead(own)).toBe(true)
  })

  it('stays when the line moves to another day, and leaves from there', () => {
    write(today, line)
    sync()
    write(day(1), line)
    write(today, 'nothing')
    sync()
    expect(isToRead(A)).toBe(true)
    write(day(1), 'nothing')
    sync()
    expect(isToRead(A)).toBe(false)
  })

  it('one read stays read when its line moves to another day', () => {
    write(today, line)
    sync()
    setDone(db.prepare('SELECT id FROM saved').pluck().get() as number, true)
    write(day(1), line)
    write(today, 'nothing')
    sync()
    expect(added).toEqual([A])
    expect(isToRead(A)).toBe(false)
  })

  it('takes mine, and not the job’s, when a job changes the same note before it’s looked at', () => {
    const theirs = '- https://example.com/theirs #later'
    write(today, line)
    refresh({ force: true })
    asAuthor('some-job', 'run', () => write(today, `${line}\n${theirs}`))
    sync()
    expect(added).toEqual([A])
    write(today, `${line}\n${theirs}\nmine`)
    sync()
    expect(added).toEqual([A])
    // Taken out by the job, then something else by me: it wasn't me who took it off.
    asAuthor('some-job', 'run', () => write(today, 'tidied'))
    refresh({ force: true })
    write(today, 'tidied\nmine')
    sync()
    expect(isToRead(A)).toBe(true)
  })

  it('isn’t for a job to use, nor to undo', () => {
    asAuthor('some-job', 'run', () => write(today, line))
    sync()
    write(today, `${line}\nmine`)
    sync()
    expect(added).toEqual([])
    write(day(1), '- https://example.com/b #later')
    sync()
    asAuthor('daily-review', 'after', () => write(day(1), 'tidied'))
    sync()
    expect(isToRead('https://example.com/b')).toBe(true)
  })

  it('takes one written in this same millisecond: a file’s time has fractions of one', () => {
    write(today, line)
    const now = Date.now()
    fs.utimesSync(fileOf(today), now / 1000, (now + 0.7) / 1000)
    expect(fs.statSync(fileOf(today)).mtimeMs).toBeGreaterThan(now)
    syncLaterTags(now, 0, add)
    expect(added).toEqual([A])
  })

  it('takes one written in another app, but not an old vault’s, and a deleted note takes nothing off', () => {
    fs.mkdirSync(path.join(NOTES_DIR, 'Daily'), { recursive: true })
    fs.writeFileSync(fileOf(today), line)
    fs.writeFileSync(fileOf(day(60)), '- https://example.com/old #later')
    markChanged()
    sync()
    expect(added).toEqual([A])
    trashNote(today)
    sync()
    expect(isToRead(A)).toBe(true)
  })
})
