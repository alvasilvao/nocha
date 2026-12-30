// Setting up a new install: the notes and their history (Settings → Notes), whether jobs can run here, the
// templates to start from, making the first job and starting it. What's left: setup.server.ts. Server only.
import { hostPicker, keepDaily } from '#/server/notes-place.server'
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import { listJobs } from '#/server/jobs.server'
import { makeFromIdea } from '#/server/new-job.server'
import { gettingStarted, welcomeWithChannel } from '#/server/getting-started.server'
import { NOTES_DIR } from '#/server/notes.server'
import { CODE, ROOT, dailyNaming, folders } from '#/server/paths.server'
import { startNow } from '#/server/first-runs.server'

const run = promisify(execFile)
// Dismissed, back when it was a page (Welcome).
const WELCOMED = () => path.join(ROOT, 'state', 'welcomed')
// Home opens Welcome by itself, once.
const OPENED = () => path.join(ROOT, 'state', 'welcome-opened')

export type Template = { name: string; summary: string; label: string; icon: string; at: string; needsNotes: boolean }

export type SetupState = {
  /** `path` is where Nocha sees them; `shown`, where they are on your computer (Docker: NOCHA_NOTES, as
   *  compose.yml passes it), for the page. `mounted`: they're a folder Docker mounts (bin/nocha setup
   *  --notes chooses it), so the page can only pick a folder inside it. */
  manage?: boolean
  notes: { path: string; shown: string; mounted: boolean; count: number; code: string | null; host: string | null }
  /** Runs are confined with Landlock. 'missing': this kernel hasn't it; 'refused': it refuses Nocha's folders or your notes
   *  (Docker Desktop with VirtioFS). Either way runs don't start. */
  confinement: 'works' | 'missing' | 'refused'
  /** The Getting started channel's name, while it's there. */
  gettingStarted: string | null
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

/** No job made yet. When they can't be asked, there may be some: not new. */
const noJobs = () => listJobs().then((l) => l.jobs.length === 0, () => false)

/** Your choice about the vault's history. On: the first commit now (bin/notes-commit makes the repo). */
export async function chooseNotesHistory(on: boolean) {
  // The first time, on an install that has made no job: a new one.
  const isNew = !fs.existsSync(HISTORY()) && (await noJobs())
  fs.mkdirSync(path.dirname(HISTORY()), { recursive: true })
  fs.writeFileSync(HISTORY(), on ? 'on\n' : 'off\n')
  // Before the first commit, so it's in it. A choice about the history never fails for it.
  if (isNew)
    try {
      welcomeWithChannel()
    } catch (e) {
      console.error('getting started: couldn’t write its channel:', e)
    }
  // Found by looking at the notes: kept, so it doesn't change as notes come and go.
  if (dailyNaming().from === 'notes')
    try {
      keepDaily(folders().daily, dailyNaming().format)
    } catch (e) {
      console.error('daily notes: couldn’t keep where they are:', e)
    }
  if (on) await run(path.join(CODE, 'bin', 'notes-commit'), [], { timeout: 120_000 })
  return notesHistory()
}

/** At the first start after the install, which asked for the notes folder (bin/nocha setup leaves the mark): the Getting
 * started channel at once. Elsewhere it waits for the history's choice, above. An install from before the mark never has it. */
export function newInstall() {
  const mark = path.join(ROOT, 'state', 'new-install')
  if (!fs.existsSync(mark)) return
  fs.rmSync(mark)
  if (!fs.existsSync(HISTORY())) welcomeWithChannel()
}

/** Before a job is made: jobs change notes, so a history is kept unless you chose not to (Settings → Notes). Off
 * when the vault is a git repo that's pushed somewhere: Nocha's commits would go along, so that's only if asked. */
export async function settleNotesHistory() {
  const { choice, remotes } = await notesHistory()
  if (choice !== null) return
  // Chosen even if the first commit fails: the scheduler tries again.
  await chooseNotesHistory(remotes.length === 0).catch((e: unknown) => console.error('notes history: the first commit failed:', e))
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

/** Whether Landlock works here, on Nocha's folders and your notes too (lib/landlock.py): runs need it. */
async function confinement(): Promise<SetupState['confinement']> {
  try {
    const { stdout } = await run('python3', ['-c', 'import sys; sys.path.insert(0, sys.argv[1]); import landlock; print(landlock.abi())', path.join(CODE, 'lib')], {
      timeout: 10_000,
    })
    if (!(Number(stdout.trim()) >= 1)) return 'missing'
  } catch {
    return 'missing'
  }
  const refused = (folder: string) =>
    run('python3', [path.join(CODE, 'lib', 'landlock.py'), '--check', folder], { timeout: 10_000 }).then(
      () => false,
      (e: { code?: unknown }) => e.code === 3,
    )
  return (await Promise.all([ROOT, NOTES_DIR].map(refused))).includes(true) ? 'refused' : 'works'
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
  const history = await notesHistory()
  const started = gettingStarted()
  return {
    // Getting started's are Nocha's, not yours.
    notes: { path: NOTES_DIR, shown: onHost(NOTES_DIR), mounted: !!process.env.NOCHA_BROWSE_ROOTS, host: hostPicker() ? process.env.NOCHA_NOTES_ON_HOST! : null, count: countNotes(NOTES_DIR) - (started ? countNotes(path.join(NOTES_DIR, ...started.folder.split('/'))) : 0), code: process.env.NOCHA_CODE_ON_HOST || null },
    confinement: await confinement(),
    gettingStarted: started?.name ?? null,
    history,
  }
}

/** Whether Home should open Welcome: no job yet, and not opened before (cheap). */
export async function welcomeNeeded() {
  return !fs.existsSync(OPENED()) && !fs.existsSync(WELCOMED()) && (await noJobs())
}

/** It was: Home goes to the Journal from now on. */
export function markWelcomeOpened() {
  if (fs.existsSync(OPENED())) return
  fs.mkdirSync(path.dirname(OPENED()), { recursive: true })
  fs.writeFileSync(OPENED(), new Date().toISOString() + '\n')
}

/** Makes a job from a gallery idea (New job's Add): its first run is started by the page, when Claude
 * is signed in. */
export async function addIdea(id: string, answer: string, agent?: string): Promise<{ name: string }> {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new Error('No such idea')
  await settleNotesHistory()
  return makeFromIdea(id, answer, agent)
}

/** Starts a job now (its first run). */
export async function runFirst(name: string) {
  const { jobs } = await listJobs()
  if (!jobs.some((j) => j.name === name)) throw new Error(`No job called ${name}`)
  await startNow(name)
}
