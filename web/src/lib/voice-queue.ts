// Captures (spoken or typed) waiting to be sent, kept in the browser (IndexedDB) until Nocha has saved them,
// so a thought recorded with no connection isn't lost. Browser only.
import { changeKey } from '#/lib/change-key'
import type { DmId } from '#/lib/dm'
import { idbStore } from '#/lib/idb'

// append: words meant for a note's cursor, added to the end of that note (noteId) when sent.
// note: from before the Note button went; sent as today. A DM's channel: for its agent.
// claude: from before the DM button; the default agent's.
// Either a recording (wav) or words typed or already written out (text).
// key: its own, so that sent twice (the answer never came) it's saved once (server/once.server.ts).
// held: a recording this page is still writing out (typed: the words typed with it). Nobody sends it meanwhile; if
// the page goes away first, it's sent like the rest (adoptLeft).
export type Pending = {
  id?: number
  key?: string
  wav?: Blob
  text?: string
  to: 'today' | 'note' | 'task' | 'append' | 'claude' | DmId
  at: number
  noteId?: string
  title?: string
  held?: string
  typed?: string
}

const run = idbStore('nocha-voice', 'captures')

export const addPending = (p: Pending) => run('readwrite', (s) => s.add(p)) as Promise<number>
export const allPending = () => run('readonly', (s) => s.getAll()) as Promise<Pending[]>
export const removePending = (id: number) => run('readwrite', (s) => s.delete(id))
const putPending = (p: Pending) => run('readwrite', (s) => s.put(p))

export type Held = {
  key: string
  /** Its words are saved: it goes. */
  drop: () => Promise<void>
  /** It couldn't be written out here: it's sent as a recording. False if it wasn't kept (private mode). */
  release: () => Promise<boolean>
}

const LOCK = 'nocha-recording:'
/** Without Web Locks: another page's is given this long. */
const LEFT_MS = 15 * 60_000
const mine = new Set<string>()

/** Keeps a recording while its words are written out: from now on, closing the app doesn't lose it. */
export function holdRecording(p: Omit<Pending, 'id' | 'key' | 'held'>): Held {
  const key = changeKey()
  mine.add(key)
  let unlock = () => {}
  const over = new Promise<void>((r) => (unlock = r))
  const kept = (async () => {
    // The lock first: it says this page still has it, and goes with the page.
    if (navigator.locks) await new Promise<void>((ready) => void navigator.locks.request(LOCK + key, () => (ready(), over)).catch(() => ready()))
    return addPending({ ...p, key, held: key })
  })().catch(() => null)
  const end = () => {
    mine.delete(key)
    unlock()
  }
  return {
    key,
    drop: async () => {
      const id = await kept
      if (id !== null) await removePending(id).catch(() => {})
      end()
    },
    release: async () => {
      const id = await kept
      const { typed: _typed, ...rest } = p
      const ok = id !== null && (await putPending({ ...rest, id, key }).then(() => true, () => false))
      end()
      return ok
    },
  }
}

/** Recordings held by a page that's gone wait like the rest from now on, the words typed with them on their own. */
export async function adoptLeft(all: Pending[], now = Date.now()) {
  const held = all.filter((p) => p.held && !mine.has(p.held))
  if (!held.length) return
  const locks = navigator.locks ? new Set((await navigator.locks.query()).held?.map((l) => l.name)) : null
  for (const p of held) {
    if (locks ? locks.has(LOCK + p.held) : now - p.at < LEFT_MS) continue
    const { typed, held: _held, ...rest } = p
    if (typed) await addPending({ text: typed, to: p.to, at: p.at, noteId: p.noteId, title: p.title, key: changeKey() })
    await putPending(rest)
  }
}
