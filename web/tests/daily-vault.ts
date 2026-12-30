// Nocha on a vault whose Obsidian keeps daily notes some way: read once, when the server's modules load, so each way has a
// test file of its own.
import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, expect, it } from 'vitest'
import { formatDate } from '#/lib/daily-name'

const vault = process.env.NOTES_DIR!
export const put = (id: string, text: string) => {
  const f = path.join(vault, `${id}.md`)
  fs.mkdirSync(path.dirname(f), { recursive: true })
  fs.writeFileSync(f, text)
}
export const read = (id: string) => fs.readFileSync(path.join(vault, `${id}.md`), 'utf8')

export function onVault(folder: string, format: string) {
  const at = (rel: string) => (folder ? `${folder}/${rel}` : rel)
  const id = (d: Date) => at(formatDate(d, format))
  const [d1, d2] = [new Date(2026, 11, 3, 9), new Date(2026, 11, 4, 9)]
  const sync = async () => {
    const { refresh } = await import('#/server/notes.server')
    const { syncFeeds } = await import('#/server/feeds.server')
    refresh({ force: true })
    syncFeeds({ force: true })
  }
  const journal = async () => {
    const { channelPage } = await import('#/server/channels.server')
    return channelPage('journal') as { messages: { id: number; noteId: string | null }[]; pinned: { noteId: string | null }[] }
  }

  beforeAll(() => {
    fs.writeFileSync(path.join(process.env.NOCHA_HOME!, 'nocha.toml'), '')
    fs.mkdirSync(path.join(vault, '.obsidian'), { recursive: true })
    fs.writeFileSync(path.join(vault, '.obsidian', 'daily-notes.json'), JSON.stringify({ folder, format }))
  })

  it('writes the day where Obsidian would, and reads it back', async () => {
    const { ensureDaily, parseDaily } = await import('#/server/periodic.server')
    expect(ensureDaily(d1)).toBe(id(d1))
    expect(read(id(d1))).toBe('')
    expect(parseDaily(id(d1))?.getDate()).toBe(3)
  })

  it('the Journal is the days, and nothing else', async () => {
    put(id(d1), 'one')
    put(id(d2), 'two')
    for (const n of [at('2026-W49'), at('2026-12'), 'Ideas', 'Jobs/Ride/2026-12-05']) put(n, `not a day: ${n}`)
    await sync()
    const page = await journal()
    expect(page.messages.map((m) => m.noteId)).toEqual([id(d1), id(d2)])
    expect(page.pinned).toEqual([])
    // What isn't a post is found as a note.
    const { searchNotes } = await import('#/server/notes.server')
    expect(searchNotes('not a day').map((h) => h.id).sort()).toEqual([at('2026-W49'), at('2026-12'), 'Ideas', 'Jobs/Ride/2026-12-05'].sort())
    expect(searchNotes('two')).toEqual([])
  })

  it('a reply’s thread is kept in one place, and isn’t a day', async () => {
    const { postMessage } = await import('#/server/messages.server')
    const { threadNoteOf, postNoteOfThreadNote } = await import('#/server/thread-notes.server')
    const post = (await journal()).messages[0]
    postMessage({ channel: 'daily', threadId: post.id, body: 'an answer', author: 'me' } as Parameters<typeof postMessage>[0])
    const thread = threadNoteOf(id(d1))
    expect(thread).toBe(at(`Threads/${formatDate(d1, format)}`))
    expect(read(thread)).toContain('an answer')
    expect(postNoteOfThreadNote(thread)).toBe(id(d1))
    await sync()
    expect((await journal()).messages).toHaveLength(2)
    const { cachedTree } = await import('#/server/notes-tree.server')
    const { posts } = cachedTree().tree
    expect(posts[id(d1)]).toMatchObject({ channel: 'journal', thread: false })
    expect(posts[thread]).toMatchObject({ channel: 'journal', thread: true })
    expect(posts['Ideas']).toBeUndefined()
  })

  return { at, id, sync, journal }
}
