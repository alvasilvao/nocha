// The channels a ~name and the folders a /path in a text can mean (lib/place-links.ts), as they are now. Server only.
import { stmt } from './db.server'
import { channelMarks, folders, treeVersion } from './notes-index.server'
import { channelHref } from '#/lib/channel-link'
import { escapeHtml } from '#/lib/html'
import { noteSlug } from '#/lib/note-links'
import { placeFinder, placeName, placesIn, written } from '#/lib/place-links'
import type { FindPlace, Place } from '#/lib/place-links'

let kept: { key: string; find: FindPlace } | undefined

/** What finds them, made again only when a channel or a folder changed; `key` says which one it is. */
export function places() {
  const names = stmt(`SELECT ifnull(group_concat(name || ':' || ifnull(folder, ''), '|'), '') AS all_ FROM channels`).get() as { all_: string }
  const projects = stmt('SELECT id, ref FROM projects ORDER BY id').all() as { id: number; ref: string }[]
  const key = `${treeVersion()} ${names.all_} ${JSON.stringify(projects)}`
  if (kept?.key === key) return kept
  const rows = stmt('SELECT name, folder FROM channels').all() as { name: string; folder: string | null }[]
  const tagged = new Set([...channelMarks().keys()].map((f) => f.toLowerCase()))
  const marked = rows.flatMap((r) => (r.folder && tagged.has(r.folder.toLowerCase()) ? [{ folder: r.folder, name: r.name }] : []))
  return (kept = { key, find: placeFinder({ projects, channels: rows.map((r) => r.name), folders: folders(), marked }) })
}

function hrefOf(p: Place) {
  if (p.project) return '/projects/' + p.project
  if (p.channel) return channelHref(p.channel)
  return '/folders/' + noteSlug(p.folder!).split('/').map(encodeURIComponent).join('/')
}

export function placeHtml(asWritten: string, p: Place) {
  const name = placeName(p, asWritten)
  return `<a href="${escapeHtml(hrefOf(p))}" class="place-link" data-place="${escapeHtml(name)}">${escapeHtml(written(name))}</a>`
}

// Resolve only the current message. The runner checks the answering agent's or job's
// live permissions before giving the model a path. Never send note contents here.
export function referencedProjects(text: string) {
  if (!text.includes('/:')) return undefined
  const refs = new Set<number>()
  for (const { place } of placesIn(text.replace(/^\s*>.*$/gm, ''), places().find)) {
    if (place.project) refs.add(place.project)
  }
  if (!refs.size) return undefined
  const rows = stmt('SELECT id, ref, overview FROM projects').all() as { id: number; ref: string; overview: string }[]
  return rows.filter((p) => refs.has(p.id)).map(({ ref, overview }) => ({ ref, overview }))
}
