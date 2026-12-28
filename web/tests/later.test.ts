// Read later's states (server/later.server.ts): archived, and a reminder that brings a link back once.
import { describe, expect, it } from 'vitest'
import { db } from '#/server/db.server'
import { fireSavedReminders, removeLink, savedUrls, setArchived, setDone, setSavedReminder } from '#/server/later.server'
import { postMessage } from '#/server/messages.server'

const save = (url: string) => {
  const m = postMessage({ channel: 'later-t', body: `[x](${url})` })
  return Number(
    db.prepare("INSERT INTO saved (kind, message_id, channel_id, url, title, created_at) VALUES ('read', ?, 'later-t', ?, 'x', ?)").run(m, url, Date.now())
      .lastInsertRowid,
  )
}
const row = (id: number) => db.prepare('SELECT archived_at, done_at, remind_at, reminded_at FROM saved WHERE id = ?').get(id) as Record<string, number | null>

describe('Read later states', () => {
  it('archives and puts back', () => {
    const id = save('https://example.com/a')
    setArchived(id, true)
    expect(row(id).archived_at).not.toBeNull()
    setArchived(id, false)
    expect(row(id).archived_at).toBeNull()
  })

  it('a due reminder brings a link back once, out of the archive', async () => {
    const id = save('https://example.com/b')
    setArchived(id, true)
    const at = Date.now() + 3_600_000
    setSavedReminder(id, at)
    expect(await fireSavedReminders(at - 1)).toBe(0)
    expect(await fireSavedReminders(at + 1)).toBe(1)
    expect(row(id)).toMatchObject({ archived_at: null, done_at: null, remind_at: at })
    expect(row(id).reminded_at).not.toBeNull()
    expect(await fireSavedReminders(at + 2)).toBe(0)
  })

  it('takes a link off by its address, wherever it was saved from; one read stays', () => {
    const url = 'https://example.com/off'
    const id = save(url)
    expect(savedUrls()).toContain(url)
    removeLink(url)
    expect(row(id)).toBeUndefined()
    expect(savedUrls()).not.toContain(url)
    const read = save('https://example.com/read')
    setDone(read, true)
    removeLink('https://example.com/read')
    expect(row(read)).toBeDefined()
  })

  it('refuses times out of range', () => {
    const id = save('https://example.com/c')
    expect(() => setSavedReminder(id, Date.now() - 3_600_000)).toThrow(/next year/)
    expect(() => setSavedReminder(999_999, Date.now() + 1000)).toThrow(/No such/)
  })
})
