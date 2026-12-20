// Where the mic can insert words: the note, post or thread reply being edited. Each editor that can
// take them registers here while it's on screen; the one last written in (or opened last) is the
// target, so the mic's "Insert" goes there, at its cursor. Browser only.
import { useEffect, useRef, useSyncExternalStore } from 'react'
import type { RefObject } from 'react'
import type { NoteEditorHandle } from '#/components/NoteEditor'

export type VoiceTarget = {
  /** The note the words belong to: if its editor is gone by the time they come, they go at its end. */
  id: string
  /** For the button: Insert in “title”. */
  title: string
  editor: RefObject<NoteEditorHandle | null>
}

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
export function useVoiceTarget(id: string, title: string, editor: RefObject<NoteEditorHandle | null>, on = true) {
  const target = useRef<VoiceTarget | null>(null)
  if (!target.current || target.current.id !== id) target.current = { id, title, editor }
  target.current.title = title
  const t = target.current
  useEffect(() => {
    if (!on) return
    claim(t)
    return () => release(t)
  }, [t, on])
  return { target: t, claim: () => on && claim(t) }
}
