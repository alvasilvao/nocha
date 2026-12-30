// Text typed in a note and not saved yet (note-draft:*, components/NoteSession.tsx), for notes that aren't open:
// written offline, then the app closed. Sent when Nocha starts or answers again, not only once that note is
// opened. What can't be saved by itself (the note is gone, or changed on the same lines) waits on the Drafts page.
// Browser only.
import { useSyncExternalStore } from 'react'
import { saveNoteBody } from '#/functions/notes'
import { BUILD } from '#/lib/build'
import { changeKey } from '#/lib/change-key'
import { isUnavailable } from '#/lib/errors'
import { mergeOrClash } from '#/lib/merge3'
import { DRAFT, draftKey, moveDraft, openNotes, readDraft } from '#/lib/note-sessions'
import type { Draft } from '#/lib/note-sessions'
import { pastedWords } from '#/lib/pasted'
import { device } from '#/lib/perf'

export type StuckDraft = { id: string; body: string; why: string }

const NONE: StuckDraft[] = []
let stuck = NONE
const watchers = new Set<() => void>()

const ids = () => {
  try {
    return Object.keys(localStorage).flatMap((k) => (k.startsWith(DRAFT) ? [k.slice(DRAFT.length)] : []))
  } catch {
    return []
  }
}

function look() {
  const now = ids().flatMap((id) => {
    const d = readDraft(id)
    return d?.stuck ? [{ id, body: d.body, why: d.stuck }] : []
  })
  if (JSON.stringify(now) === JSON.stringify(stuck)) return
  stuck = now.length ? now : NONE
  for (const w of watchers) w()
}

const watch = (f: () => void) => {
  watchers.add(f)
  look()
  return () => void watchers.delete(f)
}

/** What waits on the Drafts page, kept up to date. */
export const useStuckDrafts = () => useSyncExternalStore(watch, () => stuck, () => NONE)

/** Its note is gone: what was typed waits on the Drafts page. False if nothing is kept for it. */
export function setStuck(id: string, why: string) {
  const d = readDraft(id)
  if (!d) return false
  localStorage.setItem(draftKey(id), JSON.stringify({ base: d.base, baseBody: d.baseBody, body: d.body, stuck: why } satisfies Draft))
  look()
  return true
}

export function dropDraft(id: string) {
  const was = localStorage.getItem(draftKey(id))
  localStorage.removeItem(draftKey(id))
  look()
  /** Puts it back, unless the note has another by now. */
  return () => {
    if (was !== null && localStorage.getItem(draftKey(id)) === null) localStorage.setItem(draftKey(id), was)
    look()
  }
}

/** The note it went into, 'stuck', 'away' (Nocha can't be reached), or null: left as it is (opened meanwhile, an error). */
async function sendOne(id: string, first: Draft): Promise<{ id: string } | 'stuck' | 'away' | null> {
  let d = first
  // What was sent once without an answer goes first, then what was typed after it.
  for (let i = 0; i < 3; i++) {
    const sent = d.sent ?? { key: changeKey(), body: d.body }
    d = { ...d, sent }
    const kept = JSON.stringify(d)
    localStorage.setItem(draftKey(id), kept)
    let away = false
    const r = await saveNoteBody({
      data: { id, body: sent.body, baseHash: d.base, baseBody: d.baseBody, pasted: pastedWords(d.baseBody ?? sent.body, sent.body), key: sent.key, dev: device(), build: BUILD },
    }).catch((e: unknown) => {
      away = isUnavailable(e)
      return null
    })
    // Opened and written in meanwhile: that editor has it.
    if (localStorage.getItem(draftKey(id)) !== kept) return null
    if (!r) return away ? 'away' : null
    const wait = (why: string) => {
      localStorage.setItem(draftKey(id), JSON.stringify({ base: d.base, baseBody: d.baseBody, body: d.body, stuck: why } satisfies Draft))
      moveDraft(id, r.id)
      return 'stuck' as const
    }
    if (!r.ok) return wait(r.current ? 'The note changed on the same lines meanwhile' : r.error)
    const m = r.body === sent.body ? { text: d.body } : mergeOrClash(sent.body, d.body, r.body)
    if ('clash' in m) return wait('The note changed on the same lines meanwhile')
    if (m.text === r.body) {
      localStorage.removeItem(draftKey(id))
      return { id: r.id }
    }
    d = { base: r.hash, baseBody: r.body, body: m.text }
  }
  return null
}

let running: Promise<unknown> | null = null

/** Sends them all, one tab at a time; `done` hears the notes they went into and whether any got stuck. */
export function sendNoteDrafts(done: (r: { saved: string[]; stuck: boolean }) => void) {
  if (running || !ids().length) return look()
  const run = async () => {
    const saved: string[] = []
    let anyStuck = false
    for (const id of ids()) {
      const d = readDraft(id)
      if (!d || d.stuck || (await openNotes()).has(id)) continue
      const r = await sendOne(id, d)
      if (r === 'away') break
      if (r === 'stuck') anyStuck = true
      else if (r) saved.push(r.id)
    }
    look()
    if (saved.length || anyStuck) done({ saved, stuck: anyStuck })
  }
  running = (navigator.locks ? navigator.locks.request('nocha-note-drafts', { ifAvailable: true }, (lock) => (lock ? run() : undefined)) : run())
    .catch((e: unknown) => console.warn('unsaved notes:', e))
    .finally(() => (running = null))
}
