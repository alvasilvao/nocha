// The note editor (components/NoteEditor.tsx, with CodeMirror: 150 KB compressed) is loaded when a note is
// first shown to write in, or about to be (routes/notes.$.tsx, on hover or touch), or a moment after the app
// starts, once nothing is going on (routes/__root.tsx): never in the way of the page showing.
// Offline it still opens: the service worker keeps every script of the build (public/sw.js).
// Nothing here or in what every page loads may import CodeMirror itself, only its types. Browser only.
import type { EditorView } from '@codemirror/view'
import { useEffect, useSyncExternalStore } from 'react'
import type { NoteEditor } from '#/components/NoteEditor'
import { onReachable } from '#/lib/offline'

type Loaded = typeof NoteEditor | 'failed' | null
let loaded: Loaded = null
let loading: Promise<void> | null = null
const listeners = new Set<() => void>()

function set(v: Loaded) {
  loaded = v
  for (const l of listeners) l()
}

/** Starts loading the editor, once; after a failure, tries again. */
export function loadNoteEditor() {
  if (typeof window === 'undefined') return
  loading ??= import('#/components/NoteEditor').then(
    (m) => set(m.NoteEditor),
    () => {
      loading = null
      set('failed')
    },
  )
}

/** The editor once it's here; null until then (and on the server), 'failed' if it couldn't be loaded. */
export function useNoteEditor(): Loaded {
  useEffect(() => {
    loadNoteEditor()
    return onReachable(loadNoteEditor)
  }, [])
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => loaded,
    () => null,
  )
}

/** Each editor on the page, by its element: what's selected in it, as markdown (components/QuoteSelection.tsx). */
export const editorViews = new WeakMap<Element, EditorView>()
