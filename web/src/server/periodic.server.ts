// Daily notes: one note per day, laid out like Obsidian's Daily notes plugin (folder + moment-style
// date format + template), so they line up if the folder is opened in Obsidian. Local time. Server only.
import { store, stored } from './settings.server'
import fs from 'node:fs'
import path from 'node:path'
import { createNote, fileOf, refresh, resolve } from '#/server/notes.server'
import { dailyName, dayOfDaily, formatDate, setDailyFormat } from '#/lib/daily-name'
import { parseDay, ymd } from '#/lib/dates'
import { dailyNaming, folders, ROOT } from '#/server/paths.server'

// The folder, the template and the name's format: nocha.toml's [folders], else Obsidian's (lib/nocha_home.py).
const DAILY = { folder: folders().daily, format: dailyNaming().format, template: folders().dailyTemplate }
setDailyFormat(DAILY.format)

// ── Day ↔ note ───────────────────────────────────────────────────────────────────────────

/** A day's note. The one named YYYY-MM-DD if only that one is there (lib/nocha_home.py daily_id does the same). */
export function dailyId(d: Date) {
  const id = `${DAILY.folder}/${dailyName(d)}`
  const old = `${DAILY.folder}/${ymd(d)}`
  return id !== old && !fs.existsSync(fileOf(id)) && fs.existsSync(fileOf(old)) ? old : id
}

/** The date of a daily note's id ('Daily/2026-12-13'), or null if it isn't one. */
export function parseDaily(id: string): Date | null {
  const day = id.startsWith(DAILY.folder + '/') ? dayOfDaily(id, DAILY.folder) : null
  return day ? parseDay(day) : null
}

// ── Templates ────────────────────────────────────────────────────────────────────────────

/**
 * Fills Obsidian's core template placeholders: {{title}}, {{date}}, {{time}},
 * {{date:FORMAT}} and {{time:FORMAT}}. {{date}} is the note's date for daily notes, today otherwise.
 */
export function fillTemplate(text: string, title: string, date = new Date()) {
  const now = new Date()
  return text.replace(/\{\{\s*(title|date|time)\s*(?::([^}]*))?\}\}/gi, (_m, key: string, fmt?: string) => {
    const k = key.toLowerCase()
    if (k === 'title') return title
    if (k === 'date') return formatDate(date, fmt?.trim() || 'YYYY-MM-DD')
    return formatDate(now, fmt?.trim() || 'HH:mm')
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
  return tpl !== null ? fillTemplate(tpl, formatDate(d, DAILY.format), d) : ''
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
