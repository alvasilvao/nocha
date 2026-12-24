// Where this install keeps things. Server only.
// - CODE: this repo (bin/, lib/, templates/, web/): NOCHA_CODE, else the folder above Nocha's (it runs in web/).
// - ROOT: the data folder, one person's (jobs/, state/nocha.db, logs/, nocha.toml; its own git repo, never
//   published): NOCHA_HOME, else ~/nocha. lib/jobs.py reads the same.
// - NOTES_DIR (notes.server.ts): NOTES_DIR, else nocha.toml's `notes` (bin/nocha-config), else ~/notes.
// - folders(), replyCommand(), voiceSettings(): nocha.toml's [folders], `reply` and [voice], through bin/nocha-config.
import { execFileSync } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'

export const CODE = path.resolve(process.env.NOCHA_CODE || path.resolve(process.cwd(), '..'))
/**
 * Under tests (vitest sets VITEST), both folders must be given and temporary. The tests delete what's in
 * them: run without tests/setup.ts (vitest from the repo's root, say), they'd delete the real ones.
 */
export function checkTestFolders(env: NodeJS.ProcessEnv) {
  if (!env.VITEST) return
  const tmp = path.resolve(os.tmpdir()) + path.sep
  for (const name of ['NOCHA_HOME', 'NOTES_DIR'] as const)
    if (!env[name] || !path.resolve(env[name]).startsWith(tmp))
      throw new Error(`Tests may only use temporary folders, and ${name} isn’t one. Run them from web/ with npm test.`)
}
checkTestFolders(process.env)
// A Nocha given its own notes (NOTES_DIR: a trial on a copy) gets its own data folder too, never
// ~/nocha by default: the real database next to other notes hides every post whose note the copy lacks.
if (!process.env.NOCHA_HOME && process.env.NOTES_DIR)
  throw new Error('NOCHA_HOME is unset but NOTES_DIR is set: give a trial its own data folder (NOCHA_HOME=…), never ~/nocha')
export const ROOT = path.resolve(process.env.NOCHA_HOME || path.join(os.homedir(), 'nocha'))

/** The notes vault, as the scripts see it (one reader of nocha.toml: bin/nocha-config); set in our environment
 * too, so what Nocha starts (bot-reply, the agent) uses the same one. */
export function notesDir(): string {
  let dir = process.env.NOTES_DIR
  if (!dir) {
    try {
      dir = execFileSync(path.join(CODE, 'bin', 'nocha-config'), ['notes'], {
        encoding: 'utf8',
        timeout: 5000,
        env: { ...process.env, NOCHA_HOME: ROOT },
        stdio: ['ignore', 'pipe', 'pipe'],
      }).trim()
    } catch (e) {
      console.error('nocha-config failed; notes in ~/notes:', e instanceof Error ? e.message : e)
    }
    dir = path.resolve(dir || path.join(os.homedir(), 'notes'))
    process.env.NOTES_DIR = dir
  }
  return path.resolve(dir)
}

/** The vault's folders with a meaning: nocha.toml's [folders] (lib/jobs.py has the defaults, these are the same). */
export type Folders = {
  /** A note a day: the Journal ('Daily'). */
  daily: string
  /** A new daily note starts from this note, if it's there ('Templates/Daily'). */
  dailyTemplate: string
  /** A job's channel gets its folder here ('Jobs' → Jobs/<label>). */
  jobs: string
  /** The DMs with my agents, a folder each ('DMs' → DMs/Assistant, DMs/Tutor; lib/dm.ts). */
  dms: string
  /** Pictures and files pasted or dropped in Nocha, shown with ![[name.png]] ('Attachments'). */
  attachments: string
  /** The text of links saved to Read later, a note each ('Reading'). */
  reading: string
}
const DEFAULT_FOLDERS: Folders = { daily: 'Daily', dailyTemplate: 'Templates/Daily', jobs: 'Jobs', dms: 'DMs', attachments: 'Attachments', reading: 'Reading' }

/** Voice capture (nocha.toml's [voice]; lib/jobs.py has the defaults, these are the same). */
export type VoiceSettings = {
  /** A capture starting with one of these is a to-do ('task'). */
  taskWords: string[]
  /** What transcription costs, USD an hour, for the usage on /settings. */
  pricePerHour: number
  /** A note whose lines help spell names right ('' for none). */
  keywords: string
  /** The languages people speak in, for speech to text (e.g. ['English', 'Spanish']). */
  languages: string[]
}
const DEFAULT_VOICE: VoiceSettings = { taskWords: ['task'], pricePerHour: 0.18, keywords: 'Voice/Keywords', languages: ['English'] }

type Config = { folders: Folders; reply: string; voice: VoiceSettings }
let cached: Config | undefined

/** This install's settings, read once from nocha.toml through bin/nocha-config (its JSON); the defaults if that fails. */
function config(): Config {
  if (!cached) {
    try {
      const c = JSON.parse(
        execFileSync(path.join(CODE, 'bin', 'nocha-config'), [], {
          encoding: 'utf8',
          timeout: 5000,
          env: { ...process.env, NOCHA_HOME: ROOT },
          stdio: ['ignore', 'pipe', 'pipe'],
        }),
      ) as { folders: Record<string, string>; reply: string; voice: { task_words: string[]; price_per_hour: number; keywords: string; languages: string[] } }
      const f = c.folders
      const v = c.voice
      cached = {
        folders: { daily: f.daily, dailyTemplate: f.daily_template, jobs: f.jobs, dms: f.dms ?? DEFAULT_FOLDERS.dms, attachments: f.attachments ?? DEFAULT_FOLDERS.attachments, reading: f.reading ?? DEFAULT_FOLDERS.reading },
        reply: c.reply,
        voice: { taskWords: v.task_words, pricePerHour: v.price_per_hour, keywords: v.keywords, languages: v.languages },
      }
    } catch (e) {
      console.error('nocha-config failed; the default settings:', e instanceof Error ? e.message : e)
      cached = { folders: DEFAULT_FOLDERS, reply: path.join(CODE, 'bin', 'nocha-reply'), voice: DEFAULT_VOICE }
    }
  }
  return cached
}

/** Voice capture's settings (nocha.toml's [voice]). */
export const voiceSettings = (): VoiceSettings => config().voice

/** The vault's folders (nocha.toml's [folders]). */
export const folders = (): Folders => config().folders

/**
 * The command that answers my replies in threads (nocha.toml's `reply`, default bin/nocha-reply), with
 * `start <unit> <max-seconds> <spec>`, `stop <unit>` and `running <unit>`; null when there's none:
 * then Nocha is a plain inbox (no bot answers, no DMs, no Schedule).
 */
export const replyCommand = (): string | null => config().reply || null
