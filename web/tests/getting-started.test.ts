// The Getting started channel of a new install, and Look around in Finish setting up.
import fs from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { channelPage } from '#/server/channels.server'
import { db } from '#/server/db.server'
import { gettingStarted, gettingStartedPosts, isOurs, wordingOf, writeGettingStarted } from '#/server/getting-started.server'
import { clearJobsCache } from '#/server/jobs.server'
import { didLook, skipWant } from '#/server/look-around.server'
import { putMessageOnTodo } from '#/server/message-actions.server'
import { saveBody } from '#/server/note-actions.server'
import { folderView } from '#/server/note-view.server'
import { NOTES_DIR, createNote, hashOf, readNoteFile, trashFolder } from '#/server/notes.server'
import { ensureDaily } from '#/server/periodic.server'
import { ROOT } from '#/server/paths.server'
import { setupSteps } from '#/server/setup.server'
import { sendReply } from '#/server/thread-actions.server'
import { restoreTrashed } from '#/server/trash.server'
import { chooseNotesHistory, newInstall, setupState } from '#/server/welcome.server'

const V055_END = 'Done with these? **Remove Getting started**, below, takes this channel and its folder away. You can undo it.'
const steps = () => setupSteps(new Request('http://127.0.0.1:8787/'))
const look = (names: string[]) => names.filter((s) => ['channel', 'explore', 'section'].includes(s))
const page = () => {
  const p = channelPage(gettingStarted()!.name)
  if (!p || 'redirectTo' in p) throw new Error('no channel')
  return p
}

const empty = () => {
  for (const n of fs.readdirSync(NOTES_DIR)) if (/^(Getting started|Start here|\.trash)/i.test(n)) fs.rmSync(path.join(NOTES_DIR, n), { recursive: true })
  for (const f of ['state/notes-history', 'state/start-here', 'state/new-install', 'jobs']) fs.rmSync(path.join(ROOT, f), { recursive: true, force: true })
  fs.mkdirSync(path.join(ROOT, 'jobs'), { recursive: true })
  clearJobsCache()
  db.exec("DELETE FROM settings WHERE key LIKE 'setup_%' OR key LIKE 'getting_%'; DELETE FROM trash")
  db.pragma('foreign_keys = OFF')
  db.exec("DELETE FROM messages WHERE channel_id LIKE 'folder:Getting%'; DELETE FROM gone_posts; DELETE FROM gone_channels; DELETE FROM reads WHERE channel_id LIKE 'folder:Getting%'; DELETE FROM channels WHERE id LIKE 'folder:Getting%'")
  db.pragma('foreign_keys = ON')
}
beforeEach(empty)

describe('the Getting started channel', () => {
  it('comes once the notes’ history is settled, in order, by Nocha, unread', async () => {
    expect((await setupState()).gettingStarted).toBeNull()
    expect(fs.existsSync(path.join(NOTES_DIR, 'Getting started'))).toBe(false)
    const { count } = (await setupState()).notes
    await chooseNotesHistory(false)
    const s = await setupState()
    expect(s.gettingStarted).toBe('getting-started')
    expect(s.notes.count).toBe(count) // not notes of yours
    const { channel, messages, pinned, lastReadId } = page()
    expect(channel.gettingStarted).toBe('Getting started')
    expect(pinned).toEqual([])
    expect(messages.map((m) => m.noteId)).toEqual(gettingStartedPosts().map((p) => `Getting started/${p.note}`))
    expect(messages).toHaveLength(5)
    expect(messages.every((m) => m.authorName === 'Nocha' && m.id > lastReadId)).toBe(true)
    expect(messages[4].html).toContain('<a href="/notes/today"')
    // Its example picture shows, and its PDF opens.
    expect(messages[3].html).toContain('<img src="/api/file/Getting%20started/Nocha%20example.svg"')
    expect(messages[3].html).toContain('href="/api/file/Getting%20started/Nocha%20example.pdf"')
    expect(folderView('getting-started', 'name')!.files.map((f) => f.name)).toEqual(['Nocha example.pdf', 'Nocha example.svg'])
    // Its link to another of its posts finds it.
    expect(messages[3].html).toMatch(/<a [^>]*>Welcome to Nocha<\/a>/)
  })

  it('comes at the first start when the install asked for the folder, once, the history still to choose', async () => {
    const mark = path.join(ROOT, 'state', 'new-install')
    newInstall() // no mark: an install from before, or one that wasn't asked
    expect(gettingStarted()).toBeNull()
    fs.mkdirSync(path.dirname(mark), { recursive: true })
    fs.writeFileSync(mark, '')
    newInstall()
    expect(fs.existsSync(mark)).toBe(false)
    expect(page().messages).toHaveLength(5)
    expect(look(steps().left)).toEqual(['channel', 'explore', 'section'])
    expect((await setupState()).history.choice).toBeNull()
    // Removed, neither a restart nor the history's choice brings it back.
    trashFolder('Getting started')
    newInstall()
    await chooseNotesHistory(false)
    expect(gettingStarted()).toBeNull()
  })

  it('doesn’t come to an install that had its history, a job, or the Start here note', async () => {
    fs.mkdirSync(path.join(ROOT, 'state'), { recursive: true })
    fs.writeFileSync(path.join(ROOT, 'state', 'notes-history'), 'off\n')
    await chooseNotesHistory(false)
    expect(gettingStarted()).toBeNull()
    fs.rmSync(path.join(ROOT, 'state', 'notes-history'))
    fs.writeFileSync(path.join(NOTES_DIR, 'Start here.md'), '# Start here\n')
    await chooseNotesHistory(false)
    expect(gettingStarted()).toBeNull()
    expect(look(steps().left)).toEqual([])
  })

  it('stays away once removed, comes back with Undo, and again from Help', async () => {
    await chooseNotesHistory(false)
    const post = page().messages[0].id
    const undo = trashFolder('Getting started')!
    expect(gettingStarted()).toBeNull()
    expect(look(steps().left)).toEqual(['explore', 'section'])
    fs.rmSync(path.join(ROOT, 'state', 'notes-history'))
    await chooseNotesHistory(false)
    expect(gettingStarted()).toBeNull()
    restoreTrashed(undo)
    expect(page().messages[0].id).toBe(post)
    trashFolder('Getting started')
    expect(writeGettingStarted().name).toBe('getting-started')
    expect(page().messages).toHaveLength(5)
    expect(writeGettingStarted().name).toBe('getting-started') // there: not written twice
    expect(page().messages).toHaveLength(5)
  })

  it('leaves a folder of mine by that name alone', async () => {
    fs.mkdirSync(path.join(NOTES_DIR, 'getting Started'))
    fs.writeFileSync(path.join(NOTES_DIR, 'getting Started', 'Mine.md'), 'mine\n')
    await chooseNotesHistory(false)
    expect(gettingStarted()?.folder).toBe('Getting started 2')
    expect(fs.readdirSync(path.join(NOTES_DIR, 'getting Started'))).toEqual(['Mine.md'])
  })

  // A new Nocha (its database empty) on the notes of one before, whose posts are from another day.
  const DAY = '2026-12-01'
  const before = (change?: (dir: string) => void) => {
    const dir = path.join(NOTES_DIR, 'Getting started')
    fs.mkdirSync(dir)
    fs.writeFileSync(path.join(dir, '.channel'), 'channel: folder:Getting started\n')
    for (const p of gettingStartedPosts(DAY)) fs.writeFileSync(path.join(dir, `${p.note}.md`), p.body + '\n')
    change?.(dir)
    return dir
  }
  const read = (dir: string) => Object.fromEntries(fs.readdirSync(dir).filter((n) => n.endsWith('.md')).map((n) => [n, fs.readFileSync(path.join(dir, n), 'utf8')]))
  const last = `${DAY} Start with today.md`

  it('knows every wording of its posts', () => {
    // Changed a post? Add this to WORDINGS (getting-started.server.ts), and keep the ones there.
    expect(gettingStartedPosts(DAY).filter((p) => !isOurs(p.body, DAY)).map((p) => `${p.note}: ${wordingOf(p.body, DAY)}`)).toEqual([])
  })

  it('is the one a Nocha before left, when nothing in it is mine', async () => {
    const dir = before()
    const was = read(dir)
    await chooseNotesHistory(false)
    expect(gettingStarted()?.folder).toBe('Getting started')
    expect(fs.existsSync(path.join(NOTES_DIR, 'Getting started 2'))).toBe(false)
    expect(read(dir)).toEqual(was)
    const { messages, lastReadId } = page()
    expect(messages.map((m) => m.noteId)).toEqual(gettingStartedPosts(DAY).map((p) => `Getting started/${p.note}`))
    expect(messages.every((m) => m.authorName === 'Nocha' && m.id > lastReadId)).toBe(true)
    expect(steps().channel).toBe('getting-started')
  })

  it('brings the wording of v0.5.5 up to date', async () => {
    const dir = before((d) => {
      const f = path.join(d, last)
      const text = fs.readFileSync(f, 'utf8')
      fs.writeFileSync(f, text.slice(0, text.indexOf('Done with these?')) + V055_END + '\n')
    })
    await chooseNotesHistory(false)
    expect(gettingStarted()?.folder).toBe('Getting started')
    expect(read(dir)[last].trim()).toBe(gettingStartedPosts(DAY)[4].body)
  })

  it('is still the one from before when I replied, wrote in it, added a note or removed one; what I wrote stays', () => {
    const reply = path.join('Threads', `${DAY} Reply to a post.md`)
    const changes: ((d: string) => void)[] = [
      (d) => {
        fs.mkdirSync(path.join(d, 'Threads'))
        fs.writeFileSync(path.join(d, reply), 'my reply\n')
      },
      (d) => fs.appendFileSync(path.join(d, last), 'mine\n'),
      (d) => fs.writeFileSync(path.join(d, 'Mine.md'), 'mine\n'),
      (d) => fs.rmSync(path.join(d, last)),
    ]
    for (const [i, change] of changes.entries()) {
      const dir = before(change)
      const was = read(dir)
      writeGettingStarted()
      expect(gettingStarted()?.folder, `change ${i}`).toBe('Getting started')
      expect(fs.existsSync(path.join(NOTES_DIR, 'Getting started 2'))).toBe(false)
      expect(read(dir)).toEqual({ [last]: gettingStartedPosts(DAY)[4].body + '\n', ...was })
      if (i === 0) expect(fs.readFileSync(path.join(dir, reply), 'utf8')).toBe('my reply\n')
      expect(page().messages.filter((m) => m.authorName === 'Nocha').map((m) => m.noteId)).toEqual(
        gettingStartedPosts(DAY).map((p) => `Getting started/${p.note}`),
      )
      empty()
    }
  })

  it('uses an empty folder by that name', () => {
    fs.mkdirSync(path.join(NOTES_DIR, 'Getting started'))
    expect(writeGettingStarted().name).toBe('getting-started')
    expect(page().messages).toHaveLength(5)
  })
})

describe('Look around', () => {
  it('ticks a step once all its parts are done, where they’re done', async () => {
    await chooseNotesHistory(false)
    expect(look(steps().left)).toEqual(['channel', 'explore', 'section'])
    const id = page().messages[1].id
    putMessageOnTodo(id, null, true)
    await sendReply(id, 'Hello')
    expect(steps().did).toEqual(['todo', 'reply'])
    expect(look(steps().done)).toEqual([])
    didLook('react')
    expect(look(steps().done)).toEqual(['channel'])
    putMessageOnTodo(id, null, false) // taken off: still done
    expect(look(steps().done)).toEqual(['channel'])
  })

  it('has the shortcuts, ticked once both kinds are used', async () => {
    await chooseNotesHistory(false)
    didLook('jump')
    expect(steps().left).toContain('keys')
    didLook('letters')
    expect(steps().done).toContain('keys')
  })

  it('skips a step, and asks again with Undo', async () => {
    await chooseNotesHistory(false)
    skipWant(['explore', 'section'], true)
    expect(look(steps().left)).toEqual(['channel'])
    skipWant(['explore'], false)
    expect(look(steps().left)).toEqual(['channel', 'explore'])
    skipWant(['voice', 'calendar'], true) // the optional ones too
    expect([...steps().left, ...steps().done]).not.toContain('voice')
    expect(steps().left).not.toContain('calendar')
  })

  it('asks for a first line in a day’s note, ticked once one is written', async () => {
    expect(steps().left).not.toContain('write') // not on an install that already runs
    await chooseNotesHistory(false)
    expect(steps().left).toContain('write')
    const save = (id: string, body: string) => saveBody({ id, body, baseHash: hashOf(readNoteFile(id)!), key: undefined })
    const other = createNote('Not a day', '')
    expect(save(other, 'Hello')).toMatchObject({ ok: true })
    expect(steps().left).toContain('write')
    expect(save(ensureDaily(), 'A first line')).toMatchObject({ ok: true })
    expect(steps().done).toContain('write')
    fs.rmSync(path.join(NOTES_DIR, 'Not a day.md'))
  })

  it('isn’t there, nor recorded, on an install that already runs', () => {
    didLook('react')
    writeGettingStarted() // from Help: the channel, no steps
    expect(steps()).toMatchObject({ did: [], channel: null })
    expect(look([...steps().left, ...steps().done])).toEqual([])
  })
})
