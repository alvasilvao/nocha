// The notes being edited on this page (components/NoteSession.tsx), and renaming them while they are: what's
// typed meanwhile goes to the note under its new name. Browser only.

import { spaceKey } from '#/lib/space'
import { keepLocal } from '#/lib/keep-local'

export const DRAFT = spaceKey('note-draft:')
export const draftKey = (id: string) => DRAFT + id

/**
 * Text not saved yet, in localStorage. baseBody: the text of `base`, to merge with when the note changed meanwhile
 * (older drafts lack it). sent: a save whose answer hasn't come; it's sent again as it was, before anything newer.
 * stuck: why it can't be saved by itself (lib/unsent-notes.ts).
 */
export type Draft = { base: string; body: string; baseBody?: string; sent?: { key: string; body: string }; stuck?: string }

export function readDraft(id: string): Draft | null {
  try {
    const d = JSON.parse(localStorage.getItem(draftKey(id)) ?? 'null') as Draft | null
    return d && typeof d.body === 'string' && typeof d.base === 'string' ? d : null
  } catch {
    return null
  }
}

/** One editor of a note. It can outlive its place on the page by a save. */
export type Session = {
  /** The note's name now: a rename changes it. */
  id: string
  /** On the page. */
  live: boolean
  /** Two versions to choose from are shown: nothing saves until one is. */
  blocked: () => boolean
  /** Saves what's typed, if anything is. */
  flush: () => Promise<void>
  /** Done once no save is under way. */
  settled: () => Promise<void>
  /** Being renamed, or just was: its saves wait. */
  held?: boolean
  /** Renamed from this page: an editor under the new name takes over, with its draft. */
  renamed?: boolean
}

const sessions = new Set<Session>()
const LOCK = 'nocha-note:'

/** The notes open in an editor, in any tab: each saves its own text. */
export async function openNotes() {
  const held = (await navigator.locks?.query().catch(() => null))?.held ?? []
  return new Set([...[...sessions].map((s) => s.id), ...held.flatMap((l) => (l.name?.startsWith(LOCK) ? [l.name.slice(LOCK.length)] : []))])
}
export function openSession(s: Session) {
  s.live = true
  sessions.add(s)
  // Other tabs know it's open here by this lock (openNotes).
  let release = () => {}
  const closed = new Promise<void>((r) => (release = r))
  void navigator.locks?.request(LOCK + s.id, { mode: 'shared' }, () => closed).catch(() => {})
  return () => {
    release()
    s.live = false
    sessions.delete(s)
  }
}

/** Saves what's typed in a note here, before someone else reads it. False: it isn't in the file yet (offline, or two versions to choose from). */
export async function saveTyped(id: string) {
  const open = [...sessions].filter((s) => s.id === id)
  await Promise.all(open.map((s) => s.flush()))
  return !open.some((s) => s.blocked()) && (!open.length || readDraft(id) === null)
}

/** Whether this editor may save now. Not one gone from the page by a rename, once another took over: that one has its draft. */
export const maySave = (s: Session) => !s.held && (s.live || !s.renamed || ![...sessions].some((o) => o !== s && o.id === s.id))

/** The unsaved text kept under a note's old name goes under its new one, never over text kept there. */
export function moveDraft(from: string, to: string) {
  const text = localStorage.getItem(draftKey(from))
  if (from === to || text === null || localStorage.getItem(draftKey(to)) !== null) return
  if (keepLocal(draftKey(to), text)) localStorage.removeItem(draftKey(from))
}

/** How long the page has to open the note under its new name, before the editor of the old one saves by itself. */
export const REOPEN_MS = 1500

type Failed = { ok: false; error: string }

/**
 * Renames a note, or a folder (`from`), with `run`; `to` says what it's called after. Saves of the notes in it
 * wait meanwhile. Refused while one of them has two versions to choose from: that choice would be lost.
 */
export async function renaming<R extends { ok: true }>(
  from: string,
  kind: 'note' | 'folder',
  run: () => Promise<R | Failed>,
  to: (r: R) => string,
): Promise<R | Failed> {
  const inside = (id: string) => (kind === 'note' ? id === from : id.toLowerCase().startsWith(from.toLowerCase() + '/'))
  const open = [...sessions].filter((s) => inside(s.id))
  const undecided = () => open.some((s) => s.blocked())
  if (!undecided()) await Promise.all(open.map((s) => s.flush()))
  if (undecided()) return { ok: false, error: 'This note changed somewhere else too: open it and choose a version first' }
  for (const s of open) s.held = true
  const release = () => {
    for (const s of open) {
      s.held = false
      void s.flush()
    }
  }
  try {
    await Promise.all(open.map((s) => s.settled()))
    const r = await run()
    if (!r.ok) {
      release()
      return r
    }
    const now = to(r)
    const renamed = (id: string) => (kind === 'note' ? now : now + id.slice(from.length))
    // Drafts of notes that aren't open too (written offline).
    const drafts = Object.keys(localStorage).filter((k) => k.startsWith(DRAFT) && inside(k.slice(DRAFT.length)))
    for (const k of drafts) moveDraft(k.slice(DRAFT.length), renamed(k.slice(DRAFT.length)))
    for (const s of open) {
      s.id = renamed(s.id)
      s.renamed = true
    }
    setTimeout(release, REOPEN_MS)
    return r
  } catch (e) {
    release()
    throw e
  }
}
