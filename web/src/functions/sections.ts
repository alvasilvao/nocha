// My own sections in the side panel (server/sections.server.ts). They come with the panel (getSidebar).
import { createServerFn } from '@tanstack/react-start'
import { notify } from '#/server/bus.server'
import { didLook } from '#/server/look-around.server'
import {
  createSection,
  deleteSection,
  orderSection,
  orderSections,
  renameSection,
  restoreSection,
  setInSection,
} from '#/server/sections.server'
import type { DeletedSection } from '#/server/sections.server'
import { STAR_KINDS } from '#/server/stars.server'
import type { Star } from '#/server/stars.server'

export type { PanelSection } from '#/server/sections.server'
export type { Star as SectionItem } from '#/server/stars.server'

const checkItem = (d: Star): Star => {
  if (!STAR_KINDS.includes(d?.kind)) throw new Error('Unknown kind')
  const ref = String(d.ref ?? '').slice(0, 1000)
  if (!ref) throw new Error('Nothing to add')
  return { kind: d.kind, ref }
}
const checkId = (id: number) => {
  if (!Number.isSafeInteger(id)) throw new Error('Not a section')
  return id
}
const checkName = (name: string) => {
  const s = String(name ?? '').trim().slice(0, 60)
  if (!s) throw new Error('A section needs a name')
  return s
}
const checkItems = (d: Star[]) => {
  if (!Array.isArray(d)) throw new Error('Expected a list')
  return d.map(checkItem)
}

export const newSection = createServerFn({ method: 'POST' })
  .validator((d: { name: string; item?: Star }) => ({ name: checkName(d.name), item: d.item ? checkItem(d.item) : undefined }))
  .handler(async ({ data }) => {
    const id = createSection(data.name, data.item)
    didLook('section')
    notify('sidebar')
    return { id }
  })

export const nameSection = createServerFn({ method: 'POST' })
  .validator((d: { id: number; name: string }) => ({ id: checkId(d.id), name: checkName(d.name) }))
  .handler(async ({ data }) => {
    renameSection(data.id, data.name)
    notify('sidebar')
  })

/** Deletes a section, not what's in it; what it returns undoes it (undoRemoveSection). */
export const removeSection = createServerFn({ method: 'POST' })
  .validator((id: number) => checkId(id))
  .handler(async ({ data }) => {
    const was = deleteSection(data)
    notify('sidebar')
    return was
  })

export const undoRemoveSection = createServerFn({ method: 'POST' })
  .validator((d: DeletedSection): DeletedSection => ({ id: checkId(d.id), name: checkName(d.name), position: checkId(d.position), items: checkItems(d.items) }))
  .handler(async ({ data }) => {
    restoreSection(data)
    notify('sidebar')
  })

/** Puts a channel, folder or note in a section, or takes it out. */
export const putInSection = createServerFn({ method: 'POST' })
  .validator((d: { id: number; item: Star; on: boolean }) => ({ id: checkId(d.id), item: checkItem(d.item), on: Boolean(d.on) }))
  .handler(async ({ data }) => {
    setInSection(data.id, data.item, data.on)
    notify('sidebar')
  })

export const sortSections = createServerFn({ method: 'POST' })
  .validator((ids: number[]) => {
    if (!Array.isArray(ids)) throw new Error('Expected a list')
    return ids.map(checkId)
  })
  .handler(async ({ data }) => {
    orderSections(data)
    notify('sidebar')
  })

export const sortSection = createServerFn({ method: 'POST' })
  .validator((d: { id: number; items: Star[] }) => ({ id: checkId(d.id), items: checkItems(d.items) }))
  .handler(async ({ data }) => {
    orderSection(data.id, data.items)
    notify('sidebar')
  })
