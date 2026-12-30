// Daily notes: one note per day, laid out like Obsidian's Daily notes plugin (folder + moment-style
// date format + template), so they line up if the folder is opened in Obsidian. Local time. Server only.
import { store, stored } from './settings.server'
import fs from 'node:fs'
import path from 'node:path'
import { createNote, fileOf, refresh, resolve } from '#/server/notes.server'
import { dailyName, dailyTitle, dayOfDaily, formatDate } from '#/lib/daily-name'
import { parseDay, ymd } from '#/lib/dates'
import { dailyNaming, folders, ROOT } from '#/server/paths.server'

// The folder ('' is the vault's top) and the template: nocha.toml's [folders], else Obsidian's (lib/nocha_home.py daily_setup).
// The name's format is set for lib/daily-name.ts in notes-index.server.ts.
const DAILY = { folder: folders().daily, template: folders().dailyTemplate }

// ── Day ↔ note ───────────────────────────────────────────────────────────────────────────

/** A day's note. Named another way, or in another folder in there, if only that one is there (lib/nocha_home.py daily_id does the same). */
export function dailyId(d: Date) {
  const at = (name: string) => (DAILY.folder ? `${DAILY.folder}/${name}` : name)
  const id = at(dailyName(d))
  const day = ymd(d)
  // On the disk first: one just written may not be in the index yet.
  const here = [id, at(dailyTitle(d)), at(day)].find((n) => fs.existsSync(fileOf(n)) && dayOfDaily(n, DAILY.folder) === day)
  if (here) return here
  const depth = (s: string) => s.split('/').length
  const there = [...refresh().keys()].filter((n) => dayOfDaily(n, DAILY.folder) === day && fs.existsSync(fileOf(n)))
  return there.sort((a, b) => depth(a) - depth(b) || (a < b ? -1 : 1))[0] ?? id
}

/** The date of a daily note's id ('Daily/2026-12-13'), or null if it isn't one. */
export function parseDaily(id: string): Date | null {
  const day = id.startsWith(DAILY.folder) ? dayOfDaily(id, DAILY.folder) : null
  return day ? parseDay(day) : null
}

// ── Templates ────────────────────────────────────────────────────────────────────────────

/**
 * Fills Obsidian's core template placeholders: {{title}}, {{date}}, {{time}},
 * {{date:FORMAT}} and {{time:FORMAT}}. {{date}} is the note's date for daily notes, today otherwise.
 * `formats`: for those that name none.
 */
export function fillTemplate(text: string, title: string, date = new Date(), formats: { date?: string; time?: string } = {}) {
  const now = new Date()
  return text.replace(/\{\{\s*(title|date|time)\s*(?::([^}]*))?\}\}/gi, (_m, key: string, fmt?: string) => {
    const k = key.toLowerCase()
    if (k === 'title') return title
    if (k === 'date') return formatDate(date, fmt?.trim() || formats.date || 'YYYY-MM-DD')
    return formatDate(now, fmt?.trim() || formats.time || 'HH:mm')
  })
}

/** A template's text, or null if there's no such note. */
export function readTemplate(id: string) {
  const hit = resolve(id, refresh())
  if (!hit) return null
  return fs.readFileSync(fileOf(hit.id), 'utf8')
}

function dailyBody(d: Date) {
  const tpl = readTemplate(DAILY.template)
  // No template: an empty note (the title already says the date).
  return tpl !== null ? fillTemplate(tpl, dailyTitle(d), d) : ''
}

/** The id of a day's note, created from the template if it isn't there yet. */
export function ensureDaily(d = new Date()) {
  const id = dailyId(d)
  if (!fs.existsSync(fileOf(id))) createNote(id, dailyBody(d))
  return id
}

/**
 * Nocha was opened: today's note is made, once a day (deleted, it stays deleted). Not in a new install's
 * folder until Settings → Notes is saved or a first job is made: nothing is written there before. Nor when Obsidian names
 * them in a way Nocha can't (dailyNaming): opening Nocha doesn't start a second set beside them; writing something does.
 */
export function startToday(d = new Date()) {
  const day = formatDate(d, 'YYYY-MM-DD')
  if (!fs.existsSync(path.join(ROOT, 'state', 'notes-history'))) return null
  if (dailyNaming().refused || stored('today_made') === day) return null
  const id = ensureDaily(d)
  store('today_made', day)
  return id
}
