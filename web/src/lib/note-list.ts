// A note opened from a list of notes (All notes, a folder, Recent, Starred, a tag, Search): on a computer, beside it
// (hooks/use-open-note.ts); in full, its page, whose ‹ names the list and goes back to it as it was, the note
// still beside it (components/NoteListBack.tsx). The name is kept in the page's history entry.
import type { AnyRouter } from '@tanstack/react-router'
import { noteSlug } from '#/lib/note-links'
import { closeOverlay, overlayDepth } from '#/lib/overlay'

const decode = (s: string) => {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

/** What the list at this address is called; undefined for any other page. `folders`: every folder, for its name as written. */
export function listName(pathname: string, folders: readonly string[]): string | undefined {
  const [, page, ...rest] = pathname.replace(/\/+$/, '').split('/').map(decode)
  const at = rest.join('/')
  if (page === 'recent') return 'Recent'
  if (page === 'starred') return 'Starred'
  if (page === 'search') return 'Search'
  if (page === 'tags' && at) return `#${at}`
  if (page !== 'folders') return undefined
  if (!at) return 'All notes'
  return (folders.find((f) => noteSlug(f) === noteSlug(at)) ?? at).split('/').pop()
}

/** Opens a note's page, from the list or the side pane; at `line`, if given. */
export function openFull(router: AnyRouter, slug: string, line?: string) {
  const root = router.state.matches[0]?.loaderData as { notesTree?: { folders: string[] } } | undefined
  const list = listName(router.history.location.pathname, root?.notesTree?.folders ?? [])
  return router.navigate({ to: '/notes/$', params: { _splat: slug }, search: {}, hash: line, state: { beside: true, ...(list ? { list } : {}) } })
}

/** Leaves a note's page for the note beside a list: the page it was opened in full from, else its folder. */
export function exitFull(router: AnyRouter, note: { id: string; folder: string }) {
  const { beside } = router.history.location.state as { beside?: true }
  // Over a note opened beside this one too.
  if (beside) return router.history.go(-(overlayDepth(router) + 1))
  void router.navigate({ to: '/folders/$', params: { _splat: noteSlug(note.folder) }, search: { side: noteSlug(note.id) } })
}

/** This address with ?side changed, or (null) without it. */
export function sideHref(router: AnyRouter, side: string | null) {
  const { pathname, search, hash } = router.history.location
  const params = new URLSearchParams(search)
  if (side === null) params.delete('side')
  else params.set('side', side)
  const q = params.toString()
  return `${pathname}${q ? `?${q}` : ''}${side === null && hash ? `#${hash.replace(/^#/, '')}` : ''}`
}

/** Closes the note beside the page (lib/overlay.ts). */
export const closeSide = (router: AnyRouter) => closeOverlay(router, sideHref(router, null))

/** The note beside the page has another address now (renamed, moved). */
export const moveSide = (router: AnyRouter, slug: string) => router.history.replace(sideHref(router, slug), router.history.location.state)

/** The slug of the note beside the page, if there's one. */
export const sideSlug = (router: AnyRouter) => new URLSearchParams(router.history.location.search).get('side')?.split('#')[0]
