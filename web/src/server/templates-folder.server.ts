// Where the notes to start others from are, and how they write a date: Obsidian's Templates settings, else the folder of the
// daily note's template, else Templates/. Not Nocha's own templates/ for jobs (new-job.server.ts). Server only.
import fs from 'node:fs'
import path from 'node:path'
import { NOTES_DIR } from './notes-index.server'
import { folders } from './paths.server'

export type TemplatesPlace = { folder: string; date?: string; time?: string }

export function templatesPlace(): TemplatesPlace {
  let set: Record<string, unknown> = {}
  try {
    set = (JSON.parse(fs.readFileSync(path.join(NOTES_DIR, '.obsidian', 'templates.json'), 'utf8')) as Record<string, unknown> | null) ?? {}
  } catch {}
  const said = (key: string) => (typeof set[key] === 'string' ? set[key].trim() : '')
  const daily = folders().dailyTemplate
  const folder = said('folder').replace(/^\/+|\/+$/g, '') || daily.slice(0, Math.max(0, daily.lastIndexOf('/'))) || 'Templates'
  return { folder, date: said('dateFormat') || undefined, time: said('timeFormat') || undefined }
}

/** Whether a note is one of them. */
export const isTemplate = (id: string, { folder }: TemplatesPlace) => id.toLowerCase().startsWith(folder.toLowerCase() + '/')
