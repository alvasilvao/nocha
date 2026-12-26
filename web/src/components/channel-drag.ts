// Dragging a channel's or DM's row of the side panel with a mouse: onto a section of mine puts it there
// (PanelSections.tsx), and from one onto Channels takes it out (ChannelList.tsx). The browser's own drag, so the
// panel scrolls by itself near its edges and Esc cancels. On a phone, a held row opens its menu: Add to section….
import { useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import { toast } from 'sonner'
import { putInSection, sortSection } from '#/functions/sections'
import type { PanelSection } from '#/functions/sections'
import { failed } from '#/lib/notice'

type Dragged = { id: string; name: string; from?: PanelSection }

/** Marks the drag as a channel's: what it carries can't be read until it's dropped. */
const TYPE = 'application/x-nocha-channel'
let dragged: Dragged | null = null

/** For the row's link. */
export const dragChannel = (c: Dragged) => ({
  onDragStart: (e: React.DragEvent) => {
    dragged = c
    e.dataTransfer.setData(TYPE, c.id)
    e.dataTransfer.effectAllowed = 'all'
  },
  onDragEnd: () => {
    dragged = null
  },
})

/** For where a channel can be dropped: `to`, a section, or null for out of the one it's in. `over`: one that can go there is over it. */
export function useChannelDrop(to: PanelSection | null) {
  const router = useRouter()
  const [over, setOver] = useState(false)
  const taken = (e: React.DragEvent) => (dragged && e.dataTransfer.types.includes(TYPE) && dragged.from?.id !== to?.id ? dragged : null)

  const change = async (work: () => Promise<unknown>) => {
    try {
      await work()
      return true
    } catch (e) {
      failed(e, "Couldn't move the channel")
      return false
    } finally {
      await router.invalidate()
    }
  }
  const move = async ({ id, name, from }: Dragged) => {
    const item = { kind: 'channel' as const, ref: id }
    const put = (s: PanelSection, on: boolean) => putInSection({ data: { id: s.id, item, on } })
    const undo = async () => {
      if (!from) return put(to!, false)
      await put(from, true)
      await sortSection({ data: { id: from.id, items: from.items } })
    }
    if (await change(() => (to ? put(to, true) : put(from!, false))))
      toast(to ? `${name} moved to ${to.name}` : `${name} taken out of ${from!.name}`, { action: { label: 'Undo', onClick: () => void change(undo) } })
  }

  const drop = {
    onDragOver: (e: React.DragEvent) => {
      if (!taken(e)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      setOver(true)
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setOver(false)
    },
    onDrop: (e: React.DragEvent) => {
      const c = taken(e)
      setOver(false)
      if (!c) return
      e.preventDefault()
      dragged = null // its row goes, and its dragend with it
      void move(c)
    },
  }
  return { over, drop }
}

/** Lit while a channel is over it. */
export const dropLook = 'rounded-md bg-accent/60 outline-2 -outline-offset-2 outline-ring'
