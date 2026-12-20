// Choosing where the notes are, from the page (Welcome's first step): browse folders, see how many
// notes each has and whether it's an Obsidian vault, make a new one, and use one. Using one writes
// nocha.toml's `notes` and restarts Nocha (the vault is read when it starts: notes.server's
// NOTES_DIR); Docker's restart policy brings it back. Browsing stays inside the
// places a vault may be: NOCHA_BROWSE_ROOTS (colon-separated; Docker: /notes), else the home folder,
// never hidden folders, the data folder or the code. Server only.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { NOTES_DIR } from '#/server/notes.server'
import { CODE, ROOT } from '#/server/paths.server'

export type FolderEntry = { name: string; path: string; notes: number; vault: boolean }
export type Browse = { path: string; parent: string | null; roots: string[]; current: string; folders: FolderEntry[]; here: FolderEntry }

export const roots = () =>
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

/** Markdown notes under a folder (hidden folders aside), counted up to `limit`, in at most `budget` folders. */
function count(dir: string, limit = 5000, budget = 400) {
  let n = 0
  let seen = 0
  const walk = (d: string) => {
    if (n >= limit || seen++ > budget) return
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
  return n
}

const entry = (p: string): FolderEntry => ({ name: path.basename(p) || p, path: p, notes: count(p), vault: fs.existsSync(path.join(p, '.obsidian')) })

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
  const folders = names.map((n) => path.join(at, n)).filter((p) => allowed(p)).map(entry)
  const root = roots().find((r) => inside(at, r))
  return {
    path: at,
    parent: root && at !== root ? path.dirname(at) : null,
    roots: roots(),
    current: NOTES_DIR,
    folders: folders.sort((a, b) => Number(b.vault) - Number(a.vault) || b.notes - a.notes || a.name.localeCompare(b.name)),
    here: entry(at),
  }
}

/** A new, empty folder for notes, in `parent`. */
export function makeFolder(parent: string, name: string) {
  const p = allowed(parent)
  if (!p) throw new Error('Not a place notes can go')
  const n = name.trim()
  // eslint-disable-next-line no-control-regex
  if (!n || n.startsWith('.') || /[/\\\u0000-\u001f\u007f]/.test(n) || n.length > 80) throw new Error('A folder name, without / or a leading dot')
  const made = path.join(p, n)
  if (fs.existsSync(made)) throw new Error(`There’s already a ${n} there`)
  fs.mkdirSync(made)
  return browse(made)
}

// A TOML basic string: JSON's escapes are TOML's (\n, \u0001, …), so no name can end it early.
const toml = (s: string) => JSON.stringify(s).replace(/\x7f/g, '\\u007f')

/** Uses this folder for notes: nocha.toml's `notes`, then a restart (in a moment, after the answer). */
export function chooseFolder(dir: string, restart: () => void = () => void setTimeout(() => process.exit(75), 400)) {
  const p = allowed(dir)
  if (!p) throw new Error('Not a place notes can go')
  if (p === path.resolve(NOTES_DIR)) return { path: p, restarting: false }
  if (roots().includes(p)) throw new Error('Pick a folder inside it, not the whole of it')
  if ([ROOT, CODE].some((own) => inside(path.resolve(own), p))) throw new Error('That folder holds Nocha itself: pick one inside it')
  const file = path.join(ROOT, 'nocha.toml')
  let text = ''
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch {
    // no nocha.toml yet
  }
  const line = `notes = ${toml(p)}`
  text = /^notes\s*=.*$/m.test(text) ? text.replace(/^notes\s*=.*$/m, line) : `${line}\n${text}`
  fs.writeFileSync(file, text)
  restart()
  return { path: p, restarting: true }
}
