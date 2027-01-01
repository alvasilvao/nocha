// My own sections in the side panel: channels, DMs, folders and notes under a name I gave, in the order
// dragged. A channel is in one at most, and shows only there (not in Starred or Channels); a DM, a folder or
// a note can be in several, and a DM stays in DM agents too (lib/dm.ts inOnePlace). What's in one follows its renames and deletes with the stars'
// (stars.server.ts). Server only.
import { db, stmt } from './db.server'
import { stored, store } from './settings.server'
import type { Star } from './stars.server'
import { inOnePlace } from '#/lib/dm'
import { sectionOrder } from '#/lib/section-order'

export type PanelSection = { id: number; name: string; items: Star[] }

export function sections(): PanelSection[] {
  const items = stmt('SELECT section_id AS id, kind, ref FROM section_items ORDER BY position, rowid').all() as (Star & { id: number })[]
  const rows = stmt('SELECT id, name FROM sections WHERE NOT EXISTS (SELECT 1 FROM projects WHERE section_id = sections.id AND (archived_jobs IS NOT NULL OR in_sidebar = 0)) ORDER BY position, id').all() as { id: number; name: string }[]
  return rows.map((s) => ({ ...s, items: items.filter((i) => i.id === s.id).map(({ kind, ref }) => ({ kind, ref })) }))
}

/** Puts an item in a section (at its end; a channel leaves the one it was in), or takes it out. */
export const setInSection = db.transaction((id: number, { kind, ref }: Star, on: boolean) => {
  if (!on) return void stmt('DELETE FROM section_items WHERE section_id = ? AND kind = ? AND ref = ?').run(id, kind, ref)
  if (!stmt('SELECT 1 FROM sections WHERE id = ?').get(id)) throw new Error('That section is gone')
  if (inOnePlace({ kind, ref })) stmt("DELETE FROM section_items WHERE kind = 'channel' AND ref = ? AND section_id != ?").run(ref, id)
  stmt(
    `INSERT INTO section_items (section_id, kind, ref, position)
     VALUES (?, ?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM section_items WHERE section_id = ?)) ON CONFLICT DO NOTHING`,
  ).run(id, kind, ref, id)
})

/** A new section, last, with its first item if there's one. */
export const createSection = db.transaction((name: string, item?: Star): number => {
  const id = Number(stmt('INSERT INTO sections (name, position) VALUES (?, (SELECT COALESCE(MAX(position), 0) + 1 FROM sections))').run(name).lastInsertRowid)
  if (item) setInSection(id, item, true)
  return id
})

export const renameSection = (id: number, name: string) => void stmt('UPDATE sections SET name = ? WHERE id = ?').run(name, id)

export type DeletedSection = PanelSection & { position: number }

/** Deletes a section, not what's in it. Returns it, to undo with; null if it was gone. */
export const deleteSection = db.transaction((id: number): DeletedSection | null => {
  const row = stmt('SELECT position FROM sections WHERE id = ?').get(id) as { position: number } | undefined
  if (!row) return null
  const section = sections().find((s) => s.id === id)
  if (!section) return null
  stmt('DELETE FROM sections WHERE id = ?').run(id) // its items with it
  return { ...section, position: row.position }
})

/** A deleted section back where it was; a channel put in another one meanwhile stays there. */
export const restoreSection = db.transaction((s: DeletedSection) => {
  stmt('INSERT INTO sections (id, name, position) VALUES (?, ?, ?) ON CONFLICT DO NOTHING').run(s.id, s.name, s.position)
  const taken = stmt("SELECT 1 FROM section_items WHERE kind = 'channel' AND ref = ?")
  for (const i of s.items) if (!inOnePlace(i) || !taken.get(i.ref)) setInSection(s.id, i, true)
})

const ORDER = 'section_order'

/** Every section's id, mine and Nocha's (lib/section-order.ts), in the order dragged. A hidden project's too: it keeps its place. */
export const panelSections = () => {
  const mine = stmt('SELECT id FROM sections ORDER BY position, id', true).all() as number[]
  return sectionOrder(JSON.parse(stored(ORDER) ?? '[]') as number[], mine)
}

/** The sections in this order, Nocha's among them; any left out (not shown there) keep their places. */
export const orderSections = db.transaction((ids: number[]) => {
  const now = panelSections()
  const next = [...new Set(ids)].filter((id) => now.includes(id))
  const moved = new Set(next)
  const order = now.map((id) => (moved.has(id) ? next.shift()! : id))
  store(ORDER, JSON.stringify(order))
  order.filter((id) => id > 0).forEach((id, i) => stmt('UPDATE sections SET position = ? WHERE id = ?').run(i + 1, id))
})

/** A section's items in this order; any left out keep their order after them. */
export const orderSection = db.transaction((id: number, order: Star[]) => {
  const rest = (sections().find((s) => s.id === id)?.items ?? []).filter((s) => !order.some((o) => o.kind === s.kind && o.ref === s.ref))
  const set = stmt('UPDATE section_items SET position = ? WHERE section_id = ? AND kind = ? AND ref = ?')
  ;[...order, ...rest].forEach((s, i) => set.run(i + 1, id, s.kind, s.ref))
})
