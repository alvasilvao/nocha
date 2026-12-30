// Text typed in notes that aren't open is sent by itself (lib/unsent-notes.ts), and never twice.
import { beforeEach, expect, it, vi } from 'vitest'
import { hashOf } from '#/server/hash.server'
import { readNoteFile, saveNote } from '#/server/notes.server'
import { markSent, wasSent } from '#/server/once.server'
import { vault } from './helpers'

// The server's saveNoteBody, with a network that can lose the request or its answer.
const net = vi.hoisted(() => ({ lose: '' as '' | 'request' | 'answer', calls: 0, during: () => {} }))
vi.mock('#/functions/notes', () => ({
  saveNoteBody: async ({ data: d }: { data: { id: string; body: string; baseHash: string; baseBody?: string; key: string } }) => {
    net.calls++
    const gone = () => new TypeError('Failed to fetch')
    if (net.lose === 'request') throw gone()
    const there = wasSent(d.key) ? readNoteFile(d.id) : null
    let r
    if (there !== null) r = { ok: true, id: d.id, hash: hashOf(there), body: there, at: 1 }
    else
      try {
        r = { ok: true, id: d.id, ...saveNote(d.id, d.body, d.baseHash, d.baseBody), at: 1 }
        markSent(d.key)
      } catch (e) {
        const body = readNoteFile(d.id)
        r = { ok: false, id: d.id, error: (e as Error).message, current: body === null ? null : { body, hash: hashOf(body), at: 1 } }
      }
    net.during()
    if (net.lose === 'answer') throw gone()
    return r
  },
}))
vi.mock('#/lib/perf', () => ({ device: () => 'test' }))

const store = new Map<string, string>()
const storage = new Proxy(
  { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
  { ownKeys: () => [...store.keys()], getOwnPropertyDescriptor: (_t, k) => ({ value: store.get(String(k)), enumerable: true, configurable: true }) },
)
vi.stubGlobal('localStorage', storage)
const { sendNoteDrafts } = await import('#/lib/unsent-notes')
const { openSession } = await import('#/lib/note-sessions')

const draft = (id: string, base: string, body: string, more = {}) => store.set(`note-draft:${id}`, JSON.stringify({ base: hashOf(base), baseBody: base, body, ...more }))
const left = (id: string) => JSON.parse(store.get(`note-draft:${id}`) ?? 'null') as { body: string; stuck?: string; sent?: object } | null
const send = async () => {
  const done = vi.fn()
  sendNoteDrafts(done)
  await new Promise((r) => setTimeout(r, 30))
  return done.mock.calls[0]?.[0] as { saved: string[]; stuck: boolean } | undefined
}
beforeEach(() => {
  store.clear()
  Object.assign(net, { lose: '', calls: 0, during: () => {} })
})

it('saves what was typed offline, merged with what changed since', async () => {
  vault({ A: 'one\ntwo\nthree!', B: 'b' })
  draft('A', 'one\ntwo\nthree', 'ONE\ntwo\nthree')
  draft('B', 'b', 'b2')
  expect(await send()).toEqual({ saved: ['A', 'B'], stuck: false })
  expect([readNoteFile('A'), readNoteFile('B'), store.size]).toEqual(['ONE\ntwo\nthree!', 'b2', 0])
})

it('a save whose answer was lost is not made twice, with more typed after it', async () => {
  vault({ A: 'top\n' })
  draft('A', 'top\n', 'top\n- first\n')
  net.lose = 'answer'
  expect(await send()).toBeUndefined()
  expect(readNoteFile('A')).toBe('top\n- first\n')
  // Then opened, more typed, and closed again; and a job added a line.
  const d = left('A')!
  store.set('note-draft:A', JSON.stringify({ ...d, body: 'top\n- first, longer\n- second\n' }))
  saveNote('A', 'job\ntop\n- first\n', hashOf('top\n- first\n'))
  net.lose = ''
  expect(await send()).toEqual({ saved: ['A'], stuck: false })
  expect(readNoteFile('A')).toBe('job\ntop\n- first, longer\n- second\n')
})

it('keeps everything while Nocha is away, without trying them all', async () => {
  vault({ A: 'a', B: 'b' })
  draft('A', 'a', 'a2')
  draft('B', 'b', 'b2')
  net.lose = 'request'
  expect(await send()).toBeUndefined()
  expect([net.calls, left('A')!.body, left('B')!.body]).toEqual([1, 'a2', 'b2'])
})

it('what clashes, or has no note any more, waits with why', async () => {
  vault({ A: 'theirs' })
  draft('A', 'was', 'mine')
  draft('Gone', 'was', 'mine')
  expect(await send()).toEqual({ saved: [], stuck: true })
  expect([left('A')!.stuck, left('Gone')!.stuck, left('Gone')!.body]).toEqual([expect.stringMatching(/same lines/), expect.stringMatching(/deleted/), 'mine'])
  expect(readNoteFile('A')).toBe('theirs')
  net.calls = 0
  await send()
  expect(net.calls).toBe(0)
})

it('leaves notes open in an editor to it, and one written in meanwhile', async () => {
  vault({ A: 'a', B: 'b' })
  draft('A', 'a', 'a2')
  const close = openSession({ id: 'A', live: false, blocked: () => false, flush: async () => {}, settled: async () => {} })
  await send()
  expect(net.calls).toBe(0)
  close()
  net.during = () => draft('A', 'a', 'a2 and more')
  await send()
  expect(left('A')!.body).toBe('a2 and more')
})

it('typed in a note found gone: kept for the Drafts page, and not sent again', async () => {
  vault({})
  const { setStuck } = await import('#/lib/unsent-notes')
  draft('A', 'a', 'a, typed', { sent: { key: 'k', body: 'a, typed' } })
  expect([setStuck('A', 'Gone'), setStuck('B', 'Gone')]).toEqual([true, false])
  expect(left('A')).toMatchObject({ body: 'a, typed', stuck: 'Gone' })
  await send()
  expect(net.calls).toBe(0)
})
