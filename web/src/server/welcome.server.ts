// The Welcome flow (routes/welcome.tsx): what's set up on a new install (the notes, Claude, the phone,
// jobs), the templates to start from, making the first job and starting it. Shown until there's a
// job or it's dismissed (state/welcomed in the data folder). Server only.
import { execFile } from 'node:child_process'
import { bundledName } from './tailscale.server'
import fs from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import { listJobs } from '#/server/jobs.server'
import { galleryIdeas, makeFromIdea, makeJob } from '#/server/new-job.server'
import type { Idea } from '#/server/new-job.server'
import { NOTES_DIR, createNote, fileOf } from '#/server/notes.server'
import START_HERE from '#/server/start-here.md?raw'
import { CODE, ROOT } from '#/server/paths.server'
import { startJob } from '#/server/runs.server'

const run = promisify(execFile)
const WELCOMED = () => path.join(ROOT, 'state', 'welcomed')
// The Start here note (server/start-here.md): written once, when Welcome's first step is answered
// (the notes' history chosen, either way), never before: a new install writes nothing in someone's
// vault until they've said what Nocha may do there. Deleted, it stays deleted (state/start-here).
export const START_HERE_ID = 'Start here'
const START_WRITTEN = () => path.join(ROOT, 'state', 'start-here')
// Home opens Welcome by itself once: after that it's in Nocha menu (and the Start here note).
const OPENED = () => path.join(ROOT, 'state', 'welcome-opened')

export type Template = { name: string; summary: string; label: string; icon: string; at: string; needsNotes: boolean }

export type SetupState = {
  /** Shown on its own (from Home) until there's a job, or it's been dismissed. */
  needed: boolean
  /** `path` is where Nocha sees them; `shown`, where they are on your computer (Docker: NOCHA_NOTES, as
   *  compose.yml passes it), for the page. `mounted`: they're a folder Docker mounts (bin/nocha setup
   *  --notes chooses it), so the page can only pick a folder inside it. */
  notes: { path: string; shown: string; mounted: boolean; count: number; folders: string[] }
  /** Runs are confined with Landlock: false when this kernel hasn't it (runs refuse to start). */
  confinement: boolean
  hosts: string[]
  jobs: { name: string; label: string }[]
  templates: Template[]
  /** The gallery: good first jobs, each added in one step. */
  ideas: Idea[]
  /** Nocha's own voice has its key (else the device's dictation, or none). */
  voice: boolean
  /** The Start here note's id, while it's in the vault. */
  startHere: string | null
  history: NotesHistory
}

/** The vault's history (bin/notes-commit): what you chose, and what's there to choose about. */
export type NotesHistory = {
  /** state/notes-history: on (Nocha commits its changes every 15 minutes), off, or not chosen yet. */
  choice: 'on' | 'off' | null
  /** The vault is a git repo already (yours, or Nocha's from before). */
  git: boolean
  /** Its remotes, without any password in them: where your own git might push Nocha's commits. */
  remotes: string[]
  /** Links in the vault to places outside it: Nocha (in Docker) can't follow them. Up to 20. */
  outside: string[]
}

const HISTORY = () => path.join(ROOT, 'state', 'notes-history')

/** Links in the vault that point outside it (or nowhere), as vault paths: up to `limit`, hidden folders aside. */
function linksOutside(root: string, limit = 20) {
  const found: string[] = []
  let seen = 0
  const real = (() => {
    try {
      return fs.realpathSync(root)
    } catch {
      return root
    }
  })()
  const walk = (d: string) => {
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(d, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      if (found.length >= limit || ++seen > 50_000 || e.name.startsWith('.')) continue
      const p = path.join(d, e.name)
      if (e.isSymbolicLink()) {
        let to: string | null = null
        try {
          to = fs.realpathSync(p)
        } catch {
          // points nowhere (here)
        }
        if (!to || (to !== real && !to.startsWith(real + path.sep))) found.push(path.relative(root, p))
      } else if (e.isDirectory()) walk(p)
    }
  }
  walk(root)
  return found
}

export async function notesHistory(): Promise<NotesHistory> {
  let choice: NotesHistory['choice'] = null
  try {
    const c = fs.readFileSync(HISTORY(), 'utf8').trim()
    if (c === 'on' || c === 'off') choice = c
  } catch {
    // not chosen
  }
  const git = fs.existsSync(path.join(NOTES_DIR, '.git'))
  let remotes: string[] = []
  if (git) {
    try {
      const { stdout } = await run('git', ['-C', NOTES_DIR, 'remote', '-v'], { timeout: 5000 })
      // https://user:token@host/… → https://host/…
      remotes = [...new Set(stdout.split('\n').map((l) => l.split(/\s+/)[1]).filter(Boolean).map((u) => u.replace(/\/\/[^/@]*@/, '//')))]
    } catch {
      // not a repo after all
    }
  }
  return { choice, git, remotes, outside: linksOutside(NOTES_DIR) }
}

/** Your choice about the vault's history. On: the first commit now (bin/notes-commit makes the repo). */
export async function chooseNotesHistory(on: boolean) {
  fs.mkdirSync(path.dirname(HISTORY()), { recursive: true })
  fs.writeFileSync(HISTORY(), on ? 'on\n' : 'off\n')
  if (on) await run(path.join(CODE, 'bin', 'notes-commit'), [], { timeout: 120_000 })
  return notesHistory()
}

/** Writes the Start here note into the vault, once (a vault that has one keeps its own); with
 *  `write` false, only whether it's there. */
export function ensureStartHere(write = true) {
  const there = () => fs.existsSync(fileOf(START_HERE_ID))
  if (!write || fs.existsSync(START_WRITTEN())) return there()
  try {
    if (!there()) createNote(START_HERE_ID, START_HERE)
  } catch {
    return there()
  }
  fs.mkdirSync(path.dirname(START_WRITTEN()), { recursive: true })
  fs.writeFileSync(START_WRITTEN(), new Date().toISOString() + '\n')
  return true
}

/** Markdown notes in the vault (hidden folders aside), counted up to `limit`. */
function countNotes(dir: string, limit = 10_000) {
  let n = 0
  const walk = (d: string) => {
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(d, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      if (n >= limit || e.name.startsWith('.')) continue
      if (e.isDirectory()) walk(path.join(d, e.name))
      else if (e.name.endsWith('.md')) n++
    }
  }
  walk(dir)
  return n
}

/** A path in the container as it is on your computer: /notes/Sub is NOCHA_NOTES_ON_HOST/Sub. */
export function onHost(p: string) {
  const host = process.env.NOCHA_NOTES_ON_HOST
  const root = (process.env.NOCHA_BROWSE_ROOTS ?? '').split(':')[0]
  if (!host || !root) return p
  if (p === root) return host
  return p.startsWith(root + '/') ? host + p.slice(root.length) : p
}

/** Whether Landlock works here (lib/landlock.py's ABI): runs need it. */
async function landlockWorks() {
  try {
    const { stdout } = await run('python3', ['-c', 'import sys; sys.path.insert(0, sys.argv[1]); import landlock; print(landlock.abi())', path.join(CODE, 'lib')], {
      timeout: 10_000,
    })
    return Number(stdout.trim()) >= 1
  } catch {
    return false
  }
}

async function config(key: string) {
  try {
    return (await run(path.join(CODE, 'bin', 'nocha-config'), [key], { timeout: 10_000 })).stdout.trim()
  } catch {
    return ''
  }
}

/** The templates (templates/<name>/: README's first line, job.toml's label, icon and first time). */
export function templates(): Template[] {
  const dir = path.join(CODE, 'templates')
  let names: string[]
  try {
    names = fs.readdirSync(dir).filter((n) => fs.existsSync(path.join(dir, n, 'job.toml')))
  } catch {
    return []
  }
  return names
    .map((name) => {
      const toml = fs.readFileSync(path.join(dir, name, 'job.toml'), 'utf8')
      const readme = fs.existsSync(path.join(dir, name, 'README.md')) ? fs.readFileSync(path.join(dir, name, 'README.md'), 'utf8') : ''
      const summary = readme.split('\n').find((l) => l.trim() && !l.startsWith('#'))?.trim() ?? ''
      const str = (k: string) => new RegExp(`^${k}\\s*=\\s*"([^"]*)"`, 'm').exec(toml)?.[1] ?? ''
      const at = /^schedule\s*=\s*\[\s*"([^"]+)"/m.exec(toml)?.[1] ?? '07:00'
      // A job that reads or writes the vault's own folders needs notes to work with.
      const needsNotes = /notes(:|")/.test(/^write\s*=.*$/m.exec(toml)?.[0] ?? '') || fs.existsSync(path.join(dir, name, 'prepare'))
      return { name, summary, label: str('label'), icon: str('icon'), at, needsNotes }
    })
    .sort((a, b) => Number(a.needsNotes) - Number(b.needsNotes) || a.name.localeCompare(b.name))
}

export async function setupState(): Promise<SetupState> {
  const { jobs } = await listJobs()
  // The computer's own Tailscale (nocha.toml's hosts), and the one shipped with Nocha once it's signed in.
  const shipped = bundledName()
  const hosts = [...(await config('hosts')).split(',').filter(Boolean), ...(shipped ? [shipped] : [])]
  let folders: string[] = []
  try {
    folders = fs
      .readdirSync(NOTES_DIR, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
      .map((e) => e.name)
      .sort()
  } catch {
    // no vault yet
  }
  const history = await notesHistory()
  const startHere = ensureStartHere(history.choice !== null) ? START_HERE_ID : null
  return {
    needed: jobs.length === 0 && !fs.existsSync(WELCOMED()),
    // Start here is Nocha's, not one of yours.
    notes: { path: NOTES_DIR, shown: onHost(NOTES_DIR), mounted: !!process.env.NOCHA_BROWSE_ROOTS, count: countNotes(NOTES_DIR) - (startHere ? 1 : 0), folders },
    confinement: await landlockWorks(),
    hosts,
    jobs: jobs.map((j) => ({ name: j.name, label: `${j.icon} ${j.label}` })),
    templates: templates(),
    ideas: await galleryIdeas().catch(() => []),
    startHere,
    voice: !!process.env.MODEL_API_KEY,
    history,
  }
}

/** Whether Home should open Welcome: no job yet, not dismissed, and not opened before (cheap). */
export async function welcomeNeeded() {
  return !fs.existsSync(OPENED()) && !fs.existsSync(WELCOMED()) && (await listJobs()).jobs.length === 0
}

/** Welcome was seen: Home goes to Nocha from now on. */
export function markWelcomeOpened() {
  if (fs.existsSync(OPENED())) return
  fs.mkdirSync(path.dirname(OPENED()), { recursive: true })
  fs.writeFileSync(OPENED(), new Date().toISOString() + '\n')
}

/** Done with Welcome: Home stops opening it. */
export function dismissWelcome() {
  fs.mkdirSync(path.dirname(WELCOMED()), { recursive: true })
  fs.writeFileSync(WELCOMED(), new Date().toISOString() + '\n')
}

export type NewJob = { template: string; label: string; at: string; instructions: string }

/** Makes a job from a template, every day at `at` (New job's makeJob). */
export async function createJob(j: NewJob): Promise<{ name: string }> {
  if (!/^([01]?\d|2[0-3]):[0-5]\d$/.test(j.at)) throw new Error('A time like 07:00')
  return makeJob({ template: j.template, label: j.label, icon: '', schedule: [j.at.padStart(5, '0')], instructions: j.instructions })
}

/** Makes a job from a gallery idea (Welcome's Add): its first run is started by the page, when Claude
 * is signed in. */
export async function addIdea(id: string, answer: string, agent?: string): Promise<{ name: string }> {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new Error('No such idea')
  return makeFromIdea(id, answer, agent)
}

/** Starts a job now (its first run): Welcome's last step. */
export async function runFirst(name: string) {
  const { jobs } = await listJobs()
  if (!jobs.some((j) => j.name === name)) throw new Error(`No job called ${name}`)
  await startJob(name)
}
