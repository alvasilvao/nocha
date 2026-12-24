// A note renamed while it's being written in: here (lib/note-sessions.ts), or on another device
// (server/note-moves.server.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { draftKey, maySave, openSession, renaming, REOPEN_MS } from '#/lib/note-sessions'
import type { Session } from '#/lib/note-sessions'
import { nameNow } from '#/server/note-moves.server'
import { createNote, renameFolder, renameNote, trashNote } from '#/server/notes.server'
import { vault } from './helpers'

/** localStorage: its keys are the object's own, as in a browser. */
function storage() {
  const o = Object.create({
    getItem: (k: string) => (Object.hasOwn(o, k) ? o[k] : null),
    setItem: (k: string, v: string) => void (o[k] = v),
    removeItem: (k: string) => void delete o[k],
  }) as Record<string, string> & Storage
  return o
}

const closes: (() => void)[] = []
function session(id: string, more: Partial<Session> = {}) {
  const s: Session & { saves: string[] } = {
    id,
    live: false,
    saves: [],
    blocked: () => false,
    flush: async () => void (maySave(s) && s.saves.push(s.id)),
    settled: async () => {},
    ...more,
  }
  const close = openSession(s)
  closes.push(close)
  return Object.assign(s, { close })
}
const ok = (id: string) => async () => ({ ok: true as const, id })

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('localStorage', storage())
})
afterEach(() => {
  closes.splice(0).forEach((c) => c())
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('renamed on this page', () => {
  it('saves first, then holds what’s typed meanwhile and takes its draft to the new name', async () => {
    const s = session('Plan')
    const r = await renaming('Plan', 'note', async () => {
      localStorage.setItem(draftKey('Plan'), 'typed meanwhile')
      await s.flush() // its autosave: waits
      return { ok: true as const, id: 'Work/Goals' }
    }, (x) => x.id)
    expect(r.ok).toBe(true)
    expect(s.saves).toEqual(['Plan'])
    expect(localStorage.getItem(draftKey('Plan'))).toBeNull()
    expect(localStorage.getItem(draftKey('Work/Goals'))).toBe('typed meanwhile')
    // Still on the page (nothing reopened it): it saves by itself, under the new name.
    vi.advanceTimersByTime(REOPEN_MS)
    expect(s.saves).toEqual(['Plan', 'Work/Goals'])
  })

  it('leaves the saving to the editor that took over', async () => {
    const s = session('Plan')
    await renaming('Plan', 'note', ok('Goals'), (x) => x.id)
    s.close()
    const next = session('Goals')
    vi.advanceTimersByTime(REOPEN_MS)
    expect(s.saves).toEqual(['Plan'])
    next.close()
    await s.flush()
    expect(s.saves).toEqual(['Plan', 'Goals'])
  })

  it('is refused while there are two versions to choose from, also if the save before it finds them', async () => {
    const run = vi.fn(ok('Goals'))
    const s = session('Plan', { blocked: () => true })
    expect(await renaming('Plan', 'note', run, (x) => x.id)).toMatchObject({ ok: false })
    s.close()
    let clash = false
    session('Plan', { blocked: () => clash, flush: async () => void (clash = true) })
    expect(await renaming('Plan', 'note', run, (x) => x.id)).toMatchObject({ ok: false })
    expect(run).not.toHaveBeenCalled()
  })

  it('saves on under the old name when the rename fails', async () => {
    const s = session('Plan')
    await renaming('Plan', 'note', async () => ({ ok: false as const, error: 'Taken' }), () => '')
    expect(s.saves).toEqual(['Plan', 'Plan'])
    await expect(renaming('Plan', 'note', () => Promise.reject(new Error('offline')), () => '')).rejects.toThrow('offline')
    expect(s.held).toBe(false)
  })

  it('a folder: every note in it, open or not, and no other; a draft already there stays', async () => {
    const s = session('Work/Sub/Plan')
    const other = session('Workshop/Plan')
    for (const id of ['Work/Closed', 'Workshop/Plan', 'Work/Both', 'Job/Both']) localStorage.setItem(draftKey(id), id)
    await renaming('Work', 'folder', async () => ({ ok: true as const, folder: 'Job' }), (x) => x.folder)
    expect([s.id, other.id]).toEqual(['Job/Sub/Plan', 'Workshop/Plan'])
    expect(localStorage.getItem(draftKey('Job/Closed'))).toBe('Work/Closed')
    expect(localStorage.getItem(draftKey('Workshop/Plan'))).toBe('Workshop/Plan')
    expect(localStorage.getItem(draftKey('Job/Both'))).toBe('Job/Both')
    expect(localStorage.getItem(draftKey('Work/Both'))).toBe('Work/Both')
  })
})

describe('renamed on another device', () => {
  it('leads to the name it has now, through every rename', () => {
    vault({ 'Work/Plan': 'x', 'Work/Other': 'y' })
    renameNote('Work/Plan', 'Work/Goals')
    renameFolder('Work', 'Job')
    expect(nameNow('Work/Plan')).toBe('Job/Goals')
    expect(nameNow('Work/Goals')).toBe('Job/Goals')
    expect(nameNow('Work/Other')).toBe('Job/Other')
    renameNote('Job/Goals', 'Work/Plan')
    expect(nameNow('Work/Plan')).toBe('Work/Plan')
    expect(nameNow('Job/Goals')).toBe('Work/Plan')
  })

  it('never leads to another note once the name was used again, or to one that’s gone', () => {
    vault({ Plan: 'x' })
    renameNote('Plan', 'Goals')
    createNote('Plan', 'new')
    trashNote('Plan')
    expect(nameNow('Plan')).toBe('Plan')

    renameNote('Goals', 'Aims')
    trashNote('Aims')
    expect(nameNow('Goals')).toBe('Goals')
  })
})
