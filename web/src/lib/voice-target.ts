// Where the mic can insert words: the note, post or thread reply being edited. Each editor that can
// take them registers here while it's on screen; the one last written in (or opened last) is the
// target, so the mic's "Insert" goes there, at its cursor. Browser only.
import { useEffect, useRef, useSyncExternalStore } from 'react'
import type { RefObject } from 'react'
import type { NoteEditorHandle } from '#/components/NoteEditor'

export type VoiceTarget = {
  /** The note the words belong to: if its editor is gone by the time they come, they go at its end. */
  id: string
  /** The note's name; for a box to write in, what it is ("this thread"). */
  title: string
  /** It's a note, not a reply or question box. */
  note?: boolean
  editor: RefObject<NoteEditorHandle | null>
}

/** What the button calls it: a note by its name alone ("2026-12-24") reads as another one, the day's. */
export const targetName = (t: VoiceTarget) => (t.note ? 'this note' : t.title)

/** Which note "this note" is: its name after its folder's, as many are named by their date. */
export const targetWhere = (t: VoiceTarget) => (t.note ? [...t.id.split('/').slice(-2, -1), t.title].join(' / ') : '')

// Newest last.
let targets: VoiceTarget[] = []
const listeners = new Set<() => void>()
const changed = () => listeners.forEach((l) => l())

function claim(t: VoiceTarget) {
  if (targets[targets.length - 1] === t) return
  targets = [...targets.filter((x) => x !== t), t]
  changed()
}

function release(t: VoiceTarget) {
  if (!targets.includes(t)) return
  targets = targets.filter((x) => x !== t)
  changed()
}

export const currentTarget = () => targets[targets.length - 1] ?? null

export function useCurrentTarget() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    currentTarget,
    () => null,
  )
}

/**
 * Makes an editor a place the mic can insert into while `on`. Returns claim(), for when it's written
 * in (focus): that makes it the target again.
 */
export function useVoiceTarget(id: string, title: string, editor: RefObject<NoteEditorHandle | null>, on = true, note = false) {
  const target = useRef<VoiceTarget | null>(null)
  if (!target.current || target.current.id !== id) target.current = { id, title, editor, note }
  target.current.title = title
  const t = target.current
  useEffect(() => {
    if (!on) return
    claim(t)
    return () => release(t)
  }, [t, on])
  return { target: t, claim: () => on && claim(t) }
}
