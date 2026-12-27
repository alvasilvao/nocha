// Asking an agent about a note, from the note: a new thread in its DM, open beside the note (?side=thread:new, then
// ?side=thread:<post id>; components/ThreadSidePane.tsx). The question starts with a line that links the note: it's
// what the agent goes by (lib/claude-prompt.md), and the way back to the note from the DM.
import type { AnyRouter } from '@tanstack/react-router'
import { NEW_THREAD } from '#/lib/channel-link'
import { sideHref, sideSlug } from '#/lib/note-list'
import { openOverlay } from '#/lib/overlay'

const SIDE = 'thread:'

/** ?side for a thread, and back: its post's id, 'new' for one not asked yet; null: it's something else's. */
export const threadSide = (thread: number | typeof NEW_THREAD) => `${SIDE}${thread}`
export function sideThread(side: string): number | typeof NEW_THREAD | null {
  const at = side.startsWith(SIDE) ? side.slice(SIDE.length) : ''
  return at === NEW_THREAD ? NEW_THREAD : /^[1-9]\d{0,14}$/.test(at) ? Number(at) : null
}

/** Opens a thread beside the page, in place of what's there. */
export const openThreadBeside = (router: AnyRouter, thread: number | typeof NEW_THREAD) =>
  openOverlay(router, sideHref(router, threadSide(thread)), { open: !!sideSlug(router) })

/** A note's id as a [[link]] can hold it. */
export const linkable = (id: string) => !!id && !/[[\]|#\n\r]/.test(id)

/** The question as it's posted: what it's about, then my words. */
export const aboutNote = (id: string, text: string) => `About [[${id}]]\n\n${text}`

/** What an agent's DM may do with a note, by its access in words (server/agents.server.ts DmAccess: "Daily/, Trips/"). */
export function reachOf(dm: { all_notes: boolean; reads: string; writes: string } | null, noteId: string) {
  if (!dm) return { reads: false, writes: false }
  // A place may be a folder or one note, each written with a / after it.
  const inside = (words: string) =>
    words === 'all your notes' || words.split(/(?<=\/), /).some((place) => place && `${noteId}.md/`.startsWith(place))
  return { reads: dm.all_notes || inside(dm.reads), writes: inside(dm.writes) }
}
