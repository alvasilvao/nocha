// Daily notes: one note per day, laid out like Obsidian's Daily notes plugin (folder + moment-style
// date format + template), so they line up if the folder is opened in Obsidian. Local time. Server only.
import { stmt } from '#/server/db.server'
import fs from 'node:fs'
import path from 'node:path'
import { createNote, fileOf, refresh, resolve } from '#/server/notes.server'
import { pad } from '#/lib/dates'
import { folders, ROOT } from '#/server/paths.server'

// The folder and template from nocha.toml's [folders].
const DAILY = { folder: folders().daily, format: 'YYYY-MM-DD', template: folders().dailyTemplate }

// ── Dates ────────────────────────────────────────────────────────────────────────────────

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** ISO week: the week (Mon–Sun) holding the year's first Thursday is week 1. */
export function isoWeek(d: Date) {
  const t = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  t.setDate(t.getDate() + 3 - ((t.getDay() + 6) % 7)) // Thursday of this week
  const year = t.getFullYear()
  const jan4 = new Date(year, 0, 4)
  // Round: days between can be off by an hour across a DST change.
  const days = Math.round((t.getTime() - jan4.getTime()) / 86_400_000)
  const week = 1 + Math.round((days - 3 + ((jan4.getDay() + 6) % 7)) / 7)
  return { year, week }
}

/** The subset of moment.js formats Obsidian users put in templates and folder settings. */
export function formatDate(d: Date, fmt: string) {
  return fmt.replace(
    /\[([^\]]*)\]|YYYY|GGGG|gggg|YY|MMMM|MMM|MM|M|DD|Do|D|dddd|ddd|dd|WW|ww|W|w|HH|H|mm|ss/g,
    (tok, lit) => {
      if (lit !== undefined) return lit
      const { year, week } = isoWeek(d)
      switch (tok) {
        case 'YYYY': return String(d.getFullYear())
        case 'GGGG': case 'gggg': return String(year)
        case 'YY': return pad(d.getFullYear() % 100)
        case 'MMMM': return MONTHS[d.getMonth()]
        case 'MMM': return MONTHS[d.getMonth()].slice(0, 3)
        case 'MM': return pad(d.getMonth() + 1)
        case 'M': return String(d.getMonth() + 1)
        case 'DD': return pad(d.getDate())
        case 'Do': return ordinal(d.getDate())
        case 'D': return String(d.getDate())
        case 'dddd': return DAYS[d.getDay()]
        case 'ddd': return DAYS[d.getDay()].slice(0, 3)
        case 'dd': return DAYS[d.getDay()].slice(0, 2)
        case 'WW': case 'ww': return pad(week)
        case 'W': case 'w': return String(week)
        case 'HH': return pad(d.getHours())
        case 'H': return String(d.getHours())
        case 'mm': return pad(d.getMinutes())
        case 'ss': return pad(d.getSeconds())
      }
      return tok
    },
  )
}
const ordinal = (n: number) => n + (n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th')

// ── Day ↔ note ───────────────────────────────────────────────────────────────────────────

export const dailyId = (d: Date) => `${DAILY.folder}/${formatDate(d, DAILY.format)}`

/** The date of a daily note's id ('Daily/2026-12-13'), or null if it isn't one. */
export function parseDaily(id: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(id.startsWith(DAILY.folder + '/') ? id.slice(DAILY.folder.length + 1) : '')
  if (!m) return null
  const date = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  // Reject dates that roll over (2026-02-31) so the name round-trips.
  return dailyId(date) === id ? date : null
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
 * folder until its first step (Settings → Notes) is answered: nothing is written there before.
 */
export function startToday(d = new Date()) {
  const day = formatDate(d, 'YYYY-MM-DD')
  if (!fs.existsSync(path.join(ROOT, 'state', 'notes-history'))) return null
  if (stmt("SELECT value FROM settings WHERE key = 'today_made'", true).get() === day) return null
  const id = ensureDaily(d)
  stmt("INSERT INTO settings (key, value) VALUES ('today_made', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(day)
  return id
}
