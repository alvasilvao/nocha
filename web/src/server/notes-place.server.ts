// Choosing where the notes are, from the page (Settings → Notes): browse folders, see how many
// notes each has and whether it's an Obsidian vault, make a new one, and use one. Using one writes
// nocha.toml's `notes` and restarts Nocha (the vault is read when it starts: notes.server's
// NOTES_DIR); Docker's restart policy brings it back. Browsing stays inside the
// places a vault may be: NOCHA_BROWSE_ROOTS (colon-separated; Docker: /notes), else the home folder,
// never hidden folders, the data folder or the code. Server only.
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { sendRequest, statusDir } from './management-requests.server'
import { NOTES_DIR } from '#/server/notes.server'
import { CODE, ROOT, checkConfig, dailyNaming, folders, setVoiceProvider } from '#/server/paths.server'

/** `notes`: null when counting them would have kept the list waiting. */
export type FolderEntry = { name: string; path: string; notes: number | null; vault: boolean }
export type Browse = { path: string; parent: string | null; roots: string[]; current: string; folders: FolderEntry[]; here: FolderEntry }
/** The same for the computer's folders, as the updater lists them (lib/folders.py). `usable`: the notes may be `path`. */
export type HostBrowse = { path: string; parent: string | null; home: string; folders: FolderEntry[]; here: FolderEntry; usable: boolean }

const roots = () =>
  (process.env.NOCHA_BROWSE_ROOTS || os.homedir())
    .split(':')
    .filter(Boolean)
    .map((r) => path.resolve(r))

const inside = (p: string, root: string) => p === root || p.startsWith(root + path.sep)

/** The folder, if it's somewhere a vault may be: inside a root, not hidden, not Nocha's own. */
function allowed(p: string) {
  const r = path.resolve(p)
  let real: string
  try {
    real = fs.realpathSync(r)
  } catch {
    return null
  }
  if (!roots().some((root) => inside(real, root))) return null
  if (path.relative(roots().find((root) => inside(real, root))!, real).split(path.sep).some((s) => s.startsWith('.'))) return null
  if ([ROOT, CODE].some((own) => inside(real, path.resolve(own)))) return null
  return real
}

/** Markdown notes under a folder (hidden folders and node_modules aside), counted up to `limit`, in at most `budget` folders;
 * null when time is up (`until`) first. */
export function countNotes(dir: string, { until = Infinity, limit = 5000, budget = Infinity } = {}) {
  let n = 0
  let seen = 0
  const walk = (d: string) => {
    if (n >= limit || Date.now() > until || seen++ > budget) return
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(d, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      if (n >= limit || e.name.startsWith('.') || e.name === 'node_modules') continue
      if (e.isDirectory()) walk(path.join(d, e.name))
      else if (e.name.endsWith('.md')) n++
    }
  }
  walk(dir)
  return Date.now() > until ? null : n
}

const entry = (p: string, until: number): FolderEntry => ({ name: path.basename(p) || p, path: p, notes: countNotes(p, { until, budget: 400 }), vault: fs.existsSync(path.join(p, '.obsidian')) })

export function browse(dir?: string): Browse {
  const start = dir ? allowed(dir) : (allowed(NOTES_DIR) ?? null)
  const at = start ?? roots()[0]
  let names: string[] = []
  try {
    names = fs
      .readdirSync(at, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules')
      .map((e) => e.name)
      .sort((a, b) => a.localeCompare(b))
      .slice(0, 200)
  } catch {
    // unreadable: no folders
  }
  // Counting holds up everything else here, and on a Mac each folder is slow to read (Docker): a second for them all.
  const until = Date.now() + 1000
  const here = entry(at, until)
  const folders = names.map((n) => path.join(at, n)).filter((p) => allowed(p)).map((p) => entry(p, until))
  const root = roots().find((r) => inside(at, r))
  return {
    path: at,
    parent: root && at !== root ? path.dirname(at) : null,
    roots: roots(),
    current: NOTES_DIR,
    folders: folders.sort((a, b) => Number(b.vault) - Number(a.vault) || a.name.localeCompare(b.name)),
    here,
  }
}

const read = (file: string) => {
  try {
    return fs.readFileSync(path.join(statusDir, file), 'utf8')
  } catch {
    return ''
  }
}
/** The updater is there to list the computer's folders. */
export const hostPicker = (now = Date.now()) => !!process.env.NOCHA_NOTES_ON_HOST && now / 1000 - Number(read('folders.alive')) < 90

export async function browseHost(dir?: string, wait = 20000): Promise<HostBrowse> {
  if (!hostPicker()) throw new Error('Nocha’s updater isn’t running')
  const id = randomUUID()
  sendRequest('browse', JSON.stringify({ id, path: dir ?? '' }))
  for (const until = Date.now() + wait; Date.now() < until; ) {
    await new Promise((r) => setTimeout(r, 100))
    try {
      const answer = JSON.parse(read('folders.json')) as HostBrowse & { id?: string; problem?: string }
      if (answer.id !== id) continue
      if (answer.problem) throw new Error(answer.problem)
      return answer
    } catch (e) {
      if (!(e instanceof SyntaxError)) throw e // not written yet
    }
  }
  throw new Error('The folders didn’t come back: try again')
}

export function chooseHost(dir: string) {
  if (!hostPicker()) throw new Error('Nocha’s updater isn’t running')
  fs.rmSync(path.join(statusDir, 'notes.run'), { force: true })
  sendRequest('notes', JSON.stringify({ path: dir }))
}

/** Why the last switch didn't happen, or that it's going. */
export function hostSwitch() {
  const r = Object.fromEntries(read('notes.run').split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))
  return { failed: r.state === 'failed' ? r.problem || 'It didn’t work' : null }
}

/** A new, empty folder for notes, in `parent`. */
export function makeFolder(parent: string, name: string) {
  const p = allowed(parent)
  if (!p) throw new Error('Not a place notes can go')
  const n = name.trim()
  // eslint-disable-next-line no-control-regex -- control characters are what this refuses
  if (!n || n.startsWith('.') || /[/\\\u0000-\u001f\u007f]/.test(n) || n.length > 80) throw new Error('A folder name, without / or a leading dot')
  const made = path.join(p, n)
  if (fs.existsSync(made)) throw new Error(`There’s already a ${n} there`)
  fs.mkdirSync(made)
  return browse(made)
}

// A TOML basic string: JSON's escapes are TOML's (\n, \u0001, …), so no name can end it early.
const toml = (s: string) => JSON.stringify(s).replace(/\x7f/g, '\\u007f')

const TOML = path.join(ROOT, 'nocha.toml')
const readToml = () => {
  try {
    return fs.readFileSync(TOML, 'utf8')
  } catch {
    return '' // no nocha.toml yet
  }
}

/** nocha.toml's text with these set in [folders] (or another table), the rest as it was. */
export function withFolders(text: string, set: Record<string, string>, table = 'folders') {
  const lines = text.split('\n')
  let at = lines.findIndex((l) => new RegExp(`^\\s*\\[${table}\\]\\s*(#.*)?$`).test(l))
  if (at < 0) {
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop()
    at = lines.push(...(lines.length ? [''] : []), `[${table}]`, '') - 2
  }
  for (const [key, value] of Object.entries(set)) {
    const next = lines.findIndex((l, i) => i > at && /^\s*\[/.test(l))
    const had = lines.findIndex((l, i) => i > at && (next < 0 || i < next) && new RegExp(`^\\s*${key}\\s*=`).test(l))
    if (had < 0) lines.splice(at + 1, 0, `${key} = ${toml(value)}`)
    else lines[had] = `${key} = ${toml(value)}`
  }
  return lines.join('\n')
}

/** nocha.toml written whole or not at all, its permissions kept. */
function writeToml(text: string) {
  const tmp = `${TOML}.${process.pid}.tmp`
  const mode = fs.existsSync(TOML) ? fs.statSync(TOML).mode & 0o777 : 0o600
  fs.writeFileSync(tmp, text, { mode })
  fs.renameSync(tmp, TOML)
}

/** nocha.toml's text with this on top, outside any table, the rest as it was. */
export function withTop(text: string, key: string, value: string) {
  const lines = text.split('\n')
  const line = `${key} = ${toml(value)}`
  const table = lines.findIndex((l) => /^\s*\[/.test(l))
  const had = lines.findIndex((l, i) => (table < 0 || i < table) && new RegExp(`^\\s*${key}\\s*=`).test(l))
  if (had < 0) lines.unshift(line)
  else lines[had] = line
  return lines.join('\n')
}

/** The time zone, kept in nocha.toml: put back if lib/nocha_home.py refuses it. */
export function keepTimeZone(zone: string) {
  const was = readToml()
  writeToml(withTop(was, 'timezone', zone))
  try {
    checkConfig()
  } catch (e) {
    writeToml(was)
    console.error('time zone:', e)
    throw new Error(`Nocha doesn’t know the time zone ${zone}`, { cause: e })
  }
}

/** Who turns speech into text, kept in nocha.toml's [voice] and used at once. */
export function keepVoiceProvider(id: string) {
  writeToml(withFolders(readToml(), { provider: id }, 'voice'))
  setVoiceProvider(id)
}

/** Where the daily notes are and what they're called, kept in nocha.toml: put back if lib/nocha_home.py refuses it. */
export function keepDaily(folder: string, format: string) {
  const was = readToml()
  fs.writeFileSync(TOML, withFolders(was, { daily: folder, daily_format: format }))
  try {
    checkConfig()
  } catch (e) {
    fs.writeFileSync(TOML, was)
    console.error('daily notes:', e)
    throw new Error('Nocha can’t name daily notes so: the folder is one in your notes, and the name has the day, the month and the year', { cause: e })
  }
}

/** Uses these for the daily notes, then restarts: they're read when Nocha starts. */
export function chooseDaily(folder: string, format: string, restart: () => void = () => void setTimeout(() => process.exit(75), 400)) {
  const [to, name] = [folder, format].map((s) => s.trim().replace(/^\/+|\/+$/g, ''))
  if (to === folders().daily && name === dailyNaming().format) return { restarting: false }
  keepDaily(to, name)
  restart()
  return { restarting: true }
}

/** Uses this folder for notes: nocha.toml's `notes`, then a restart (in a moment, after the answer). */
export function chooseFolder(dir: string, restart: () => void = () => void setTimeout(() => process.exit(75), 400)) {
  const p = allowed(dir)
  if (!p) throw new Error('Not a place notes can go')
  if (process.env.NOCHA_SPACE_ID) throw new Error('Use nocha space DIR to open a different space')
  if (p === path.resolve(NOTES_DIR)) return { path: p, restarting: false }
  if (roots().includes(p)) throw new Error('Pick a folder inside it, not the whole of it')
  if ([ROOT, CODE].some((own) => inside(path.resolve(own), p))) throw new Error('That folder holds Nocha itself: pick one inside it')
  const text = readToml()
  const line = `notes = ${toml(p)}`
  fs.writeFileSync(TOML, /^notes\s*=.*$/m.test(text) ? text.replace(/^notes\s*=.*$/m, () => line) : `${line}\n${text}`)
  restart()
  return { path: p, restarting: true }
}
