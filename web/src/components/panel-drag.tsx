// Dragging in the side panel with a mouse, with a line where it'd land: a row to another place in its list (Channels,
// Starred, a section of mine), or into a section, or out of one onto Channels, or onto Starred, which stars it; a section, by its name, among the others.
// The browser's own drag, so the panel scrolls by itself near its edges and Esc cancels. On a phone a held row opens
// its menu instead: Add to section…, and Edit order on the list (ReorderList.tsx).
import { useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import { toast } from 'sonner'
import { putInSection, sortSection, sortSections } from '#/functions/sections'
import type { PanelSection, SectionItem } from '#/functions/sections'
import { orderChannels, orderStars, setStarred } from '#/functions/sidebar'
import { inOnePlace } from '#/lib/dm'
import { failed } from '#/lib/notice'

/** The lists of the panel a row can be in: one of my sections, or one of Nocha's. */
export type PanelPlace = PanelSection | 'channels' | 'starred' | 'dms'
/** `elsewhere`: out of its section it doesn't go to Channels (a DM, a starred channel), so it has no place there. */
type DraggedRow = { item: SectionItem; name: string; from: PanelPlace; elsewhere?: boolean }

/** Marks the drag as the panel's: what it carries can't be read until it's dropped. */
const TYPE = 'application/x-nocha-panel'
let dragged: { row: DraggedRow } | { section: number } | null = null

export const itemKey = (i: SectionItem) => `${i.kind}:${i.ref}`

const source = (what: NonNullable<typeof dragged>, id: string) => ({
  onDragStart: (e: React.DragEvent) => {
    dragged = what
    e.dataTransfer.setData(TYPE, id)
    e.dataTransfer.effectAllowed = 'all'
  },
  onDragEnd: () => {
    dragged = null
  },
})

/** For the row's link. */
export const dragRow = (row: DraggedRow) => ({ 'data-panel-row': itemKey(row.item), ...source({ row }, itemKey(row.item)) })
/** For a section's name. Its own element has `data-panel-section`, its id. */
export const dragSection = (id: number) => source({ section: id }, String(id))

/** `list` with `what` before `before`, or last when that's null (or gone). */
export function placed(list: string[], what: string, before: string | null) {
  if (what === before) return list
  const rest = list.filter((k) => k !== what)
  const at = before === null ? -1 : rest.indexOf(before)
  return at < 0 ? [...rest, what] : [...rest.slice(0, at), what, ...rest.slice(at)]
}

/** Where a drag over a list would land: before which one (null: last), and how far down the list its line goes (null: no line). */
type Spot = { before: string | null; line: number | null }

/** `attr` marks what's in the list, with its key. */
function spotAt(e: React.DragEvent, attr: 'data-panel-row' | 'data-panel-section'): Spot {
  const all = [...e.currentTarget.querySelectorAll(`[${attr}]`)]
  if (all.length === 0) return { before: null, line: null } // empty, or folded
  const top = e.currentTarget.getBoundingClientRect().top
  for (const el of all) {
    const r = el.getBoundingClientRect()
    if (e.clientY < r.top + r.height / 2) return { before: el.getAttribute(attr), line: r.top - top }
  }
  return { before: null, line: all[all.length - 1].getBoundingClientRect().bottom - top }
}

/** The drop's handlers. `find`: where what's dragged would land, or null when it can't go there. */
function useDrop(find: (e: React.DragEvent) => Spot | null, onDrop: (spot: Spot) => void) {
  const [spot, setSpot] = useState<Spot | null>(null)
  const ours = (e: React.DragEvent) => (dragged && e.dataTransfer.types.includes(TYPE) ? find(e) : null)
  const drop = {
    onDragOver: (e: React.DragEvent) => {
      const at = ours(e)
      if (!at) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      setSpot((was) => (was && was.before === at.before && was.line === at.line ? was : at))
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setSpot(null)
    },
    onDrop: (e: React.DragEvent) => {
      const at = ours(e)
      setSpot(null)
      if (!at) return
      e.preventDefault()
      onDrop(at)
      dragged = null // its row may go, and its dragend with it
    },
  }
  return { spot, drop }
}

/** Saves a change, then reloads the panel (or says it failed). */
function useChange() {
  const router = useRouter()
  return async (work: () => Promise<unknown>, wrong: string) => {
    try {
      await work()
      return true
    } catch (e) {
      failed(e, wrong)
      return false
    } finally {
      await router.invalidate()
    }
  }
}

const same = (a: PanelPlace, b: PanelPlace) => (typeof a === 'object' && typeof b === 'object' ? a.id === b.id : a === b)

/**
 * For a list rows can be dropped on: `to`, with what's in it now, in order. `over`: one that can go there is over it;
 * `line`: how far down it would land, or null when it's the list as a whole (it's empty or folded).
 * `stars`: for Starred, all that's starred, in order; its section lists only the channels.
 */
export function useRowDrop(to: PanelSection | 'channels' | 'starred', items: SectionItem[], stars: SectionItem[] = items) {
  const change = useChange()
  const row = () => (dragged && 'row' in dragged ? dragged.row : null)
  const isStarred = (item: SectionItem) => stars.some((s) => itemKey(s) === itemKey(item))

  const saveOrder = (keys: string[]) => {
    const byKey = new Map(items.map((i) => [itemKey(i), i]))
    const order = keys.flatMap((k) => byKey.get(k) ?? [])
    if (typeof to === 'object') return sortSection({ data: { id: to.id, items: order } })
    return to === 'starred' ? orderStars({ data: order }) : orderChannels({ data: order.map((i) => i.ref) })
  }

  const move = async ({ item, name, from, elsewhere }: DraggedRow, { before, line }: Spot) => {
    const keys = items.map(itemKey)
    const key = itemKey(item)
    const next = placed(keys, key, before)
    if (same(from, to)) {
      if (next.some((k, i) => k !== keys[i])) await change(() => saveOrder(next), "Couldn't save the order")
      return
    }
    const left = typeof from === 'object' ? from : null
    const put = (s: PanelSection, on: boolean) => putInSection({ data: { id: s.id, item, on } })
    const back = async (s: PanelSection) => {
      await put(s, true)
      await sortSection({ data: { id: s.id, items: s.items } })
    }

    if (to === 'starred') {
      const was = isStarred(item)
      // A channel in a section of mine shows only there, so it leaves it; a DM, a folder or a note stays in it too.
      const leaves = inOnePlace(item) ? left : null
      const star = async () => {
        if (!was) await setStarred({ data: { ...item, on: true } })
        if (leaves) await put(leaves, false)
        if (line !== null) await orderStars({ data: next.map((k) => (k === key ? item : items[keys.indexOf(k)])) })
      }
      const undo = async () => {
        if (was) await orderStars({ data: stars })
        else await setStarred({ data: { ...item, on: false } })
        if (leaves) await back(leaves)
      }
      const done = item.kind === 'channel' ? `${name} starred` : `${name} starred: it's in Starred, under Notes`
      if (await change(star, "Couldn't star it")) toast(done, { action: { label: 'Undo', onClick: () => void change(undo, "Couldn't undo it") } })
      return
    }

    if (typeof to !== 'object') {
      const out = async () => {
        await put(left!, false)
        // Its place among them; without one (folded), where it was before.
        if (!elsewhere && line !== null) await orderChannels({ data: next.map((k) => k.slice(k.indexOf(':') + 1)) })
      }
      if (await change(out, "Couldn't move it")) toast(`${name} taken out of ${left!.name}`, { action: { label: 'Undo', onClick: () => void change(() => back(left!), "Couldn't undo it") } })
      return
    }

    const had = keys.includes(key) // a DM, a folder or a note can be in several
    const into = async () => {
      await put(to, true)
      // A channel leaves the section it was in by itself.
      if (left && !inOnePlace(item)) await put(left, false)
      if (before !== null || had) await sortSection({ data: { id: to.id, items: next.map((k) => (k === key ? item : items[keys.indexOf(k)])) } })
    }
    const undo = async () => {
      if (had) await sortSection({ data: { id: to.id, items } })
      else await put(to, false)
      if (left) await back(left)
    }
    if (await change(into, "Couldn't move it")) toast(`${name} ${left || inOnePlace(item) ? 'moved' : 'added'} to ${to.name}`, { action: { label: 'Undo', onClick: () => void change(undo, "Couldn't undo it") } })
  }

  const find = (e: React.DragEvent): Spot | null => {
    const r = row()
    if (!r) return null
    if (same(r.from, to)) return items.length > 1 ? spotAt(e, 'data-panel-row') : null
    if (typeof to === 'object') return spotAt(e, 'data-panel-row')
    if (to === 'starred') {
      if (r.item.kind === 'channel') return spotAt(e, 'data-panel-row')
      return isStarred(r.item) ? null : { before: null, line: null } // it'll be on the Starred page
    }
    if (typeof r.from !== 'object' || r.item.kind !== 'channel') return null
    return r.elsewhere ? { before: null, line: null } : spotAt(e, 'data-panel-row')
  }
  const { spot, drop } = useDrop(find, (at) => void move(row()!, at))
  return { over: spot !== null, line: spot?.line ?? null, drop }
}

/** For what holds my sections, `ids` in order, Nocha's among them (lib/section-order.ts): one dropped there goes there. */
export function useSectionDrop(ids: number[]) {
  const change = useChange()
  const find = (e: React.DragEvent) => (dragged && 'section' in dragged && ids.length > 1 ? spotAt(e, 'data-panel-section') : null)
  const { spot, drop } = useDrop(find, ({ before }) => {
    if (!dragged || !('section' in dragged)) return
    const next = placed(ids.map(String), String(dragged.section), before).map(Number)
    if (next.some((id, i) => id !== ids[i])) void change(() => sortSections({ data: next }), "Couldn't save the order")
  })
  return { line: spot?.line ?? null, drop }
}

/** Where what's dragged would land, in a list that's `relative`. */
export const DropLine = ({ at }: { at: number | null }) =>
  at === null ? null : <div aria-hidden data-drop-line className="pointer-events-none absolute inset-x-3 z-20 h-0.5 -translate-y-1/2 rounded-full bg-ring" style={{ top: at }} />

/** A list lit as a whole, while a row that has no place of its own in it is over it. */
export const dropLook = 'rounded-md bg-accent/60 outline-2 -outline-offset-2 outline-ring'
