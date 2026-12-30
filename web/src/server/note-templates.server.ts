// The notes to start others from (templates-folder.server.ts), for /template in a note. Server only.
import { dailyTitle } from '#/lib/daily-name'
import { refresh } from './notes-index.server'
import { fillTemplate, parseDaily, readTemplate } from './periodic.server'
import { isTemplate, templatesPlace } from './templates-folder.server'

/** `folder`: the one inside the templates' folder it's in, or ''. */
export type NoteTemplate = { id: string; title: string; folder: string }

/** By name, and the folder they're looked for in. */
export function noteTemplates(): { folder: string; templates: NoteTemplate[] } {
  const place = templatesPlace()
  const templates = [...refresh().values()]
    .filter((n) => isTemplate(n.id, place))
    .map(({ id }) => {
      const inside = id.slice(place.folder.length + 1)
      const cut = inside.lastIndexOf('/')
      return { id, title: inside.slice(cut + 1), folder: inside.slice(0, Math.max(0, cut)) }
    })
  return { folder: place.folder, templates: templates.sort((a, b) => a.title.localeCompare(b.title)) }
}

/** A template filled in for a note: its name, and its day if it's a daily one. */
export function templateFor(template: string, note: string) {
  const place = templatesPlace()
  const text = isTemplate(template, place) && refresh().has(template) ? readTemplate(template) : null
  if (text === null) throw new Error('That template is gone')
  const day = parseDaily(note)
  return fillTemplate(text.replace(/\r\n?/g, '\n'), day ? dailyTitle(day) : note.slice(note.lastIndexOf('/') + 1), day ?? undefined, place)
}
