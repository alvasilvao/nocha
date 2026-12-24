// Saving to Read later also writes a line in the day's note (server/later.server.ts).
import { describe, expect, it } from 'vitest'
import { db } from '#/server/db.server'
import { noteSaved, saveLink, unnoteSaved } from '#/server/later.server'
import { readNoteFile } from '#/server/notes.server'
import { dailyId } from '#/server/periodic.server'

const at = new Date(2031, 4, 6, 9, 30)
const note = () => readNoteFile(dailyId(at)) ?? ''
const add = (url: string, title: string) =>
  db.prepare("INSERT INTO saved (kind, url, title, created_at) VALUES ('read', ?, ?, ?)").run(url, title, at.getTime())

describe('Read later in the daily note', () => {
  it('writes one line a day, and takes it out again', async () => {
    const url = 'https://example.com/a_(b)'
    add(url, 'A [title] #tag')
    await noteSaved(url, Promise.resolve(), at)
    await noteSaved(url, Promise.resolve(), at)
    expect(note().match(/📖/g)).toHaveLength(1)
    expect(note()).toContain('- 09:30 📖 [A \\[title\\] \\#tag](<https://example.com/a_(b)>)')
    unnoteSaved(url, at.getTime())
    expect(note()).not.toContain('📖')
  })

  it('writes nothing for a link already taken off', async () => {
    await noteSaved('https://example.com/gone', Promise.resolve(), at)
    expect(note()).not.toContain('gone')
  })

  it('is written when a shared link is saved', async () => {
    const url = 'https://example.com/shared'
    saveLink(url, '', async () => 'The page title', async () => null)
    await expect.poll(() => readNoteFile(dailyId(new Date())) ?? '').toContain(`📖 [The page title](${url})`)
  })
})
