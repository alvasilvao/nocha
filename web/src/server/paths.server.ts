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
/** Nocha's keys: a Docker volume's file, not the space's (compose.yml); without one (tests, a trial), the data folder's .env. */
export const KEYS = process.env.NOCHA_SECRETS ? path.join(process.env.NOCHA_SECRETS, 'keys.env') : path.join(ROOT, '.env')

/**
 * What bin/nocha-config prints: the one reader of nocha.toml, which has the defaults too. Tried again when it fails
 * (a computer busy starting up); then it throws. Going on with defaults of our own would write in other folders than
 * yours: a Journal, or a whole vault, that isn't the one you use.
 */
function askConfig(...args: string[]): string {
  for (let left = 2; ; left--)
    try {
      return execFileSync(path.join(CODE, 'bin', 'nocha-config'), args, {
        encoding: 'utf8',
        timeout: 10_000,
        env: { ...process.env, NOCHA_HOME: ROOT },
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e)
      if (!left) throw new Error(`Nocha can’t read its settings (bin/nocha-config): ${why}`, { cause: e })
      console.error('nocha-config failed; trying again:', why)
    }
}

/** Nocha's default instructions for answers about the notes (lib/default-instructions.md), with this vault's folder names. */
export const defaultInstructions = () => askConfig('instructions')

/** The notes vault, as the scripts see it (one reader of nocha.toml: bin/nocha-config); set in our environment
 * too, so what Nocha starts (bot-reply, the agent) uses the same one. */
export function notesDir(): string {
  let dir = process.env.NOTES_DIR
  if (!dir) {
    dir = path.resolve(askConfig('notes').trim())
    process.env.NOTES_DIR = dir
  }
  return path.resolve(dir)
}

/** The vault's folders with a meaning: nocha.toml's [folders] (lib/nocha_home.py has the defaults). */
export type Folders = {
  /** A note a day: the Journal ('Journal'); '' is the vault's top. */
  daily: string
  /** A new daily note starts from this note, if it's there ('Templates/Daily'). */
  dailyTemplate: string
  /** A job's channel gets its folder here ('Jobs' → Jobs/<label>). */
  jobs: string
  /** The DMs with my agents, a folder each ('DMs' → DMs/Nocha, DMs/Tutor; lib/dm.ts). */
  dms: string
  /** Pictures and files pasted or dropped in Nocha, shown with ![[name.png]] ('Attachments'). */
  attachments: string
  /** The text of links saved to Read later, a note each ('Reading'). */
  reading: string
}

/** Voice capture (nocha.toml's [voice]; lib/nocha_home.py has the defaults). */
export type VoiceSettings = {
  /** A capture starting with one of these is a to-do ('task'). */
  taskWords: string[]
  /** What transcription costs, USD an hour, for the usage on /settings. */
  pricePerHour: number
  /** A note whose lines help spell names right ('' for none). */
  keywords: string
  /** The languages people speak in, for speech to text (e.g. ['English', 'Spanish']). */
  languages: string[]
  /** Who turns speech into text (Settings → Voice): '' when nothing was chosen. */
  provider: string
}

/** How daily notes are named: a moment.js format (a / in it makes folders); Obsidian's, if Nocha can't use it (lib/daily.py
 * problem); and who says where they are: nocha.toml, Obsidian (or its Periodic Notes plugin), the notes themselves, or nobody. */
export type DailyNaming = { format: string; refused: string | null; from: 'toml' | 'periodic' | 'obsidian' | 'notes' | 'default' }

/** What threads and DMs may do in the notes: allow and deny lists (lib/nocha_home.py conversation_rules). */
export type ConversationRules = { allow: string[]; deny: string[] }

type Config = { timezone: string; folders: Folders; daily: DailyNaming; reply: string; voice: VoiceSettings; conversations: ConversationRules }
let cached: Config | undefined

type Printed = {
  timezone: string
  folders: { daily: string; daily_template: string; jobs: string; dms: string; attachments: string; reading: string }
  daily_format: string
  daily_refused: DailyNaming['refused']
  daily_from: DailyNaming['from']
  reply: string
  voice: { task_words: string[]; price_per_hour: number; keywords: string; languages: string[]; provider: string }
  conversations: ConversationRules
}

/** This install's settings, read once from nocha.toml through bin/nocha-config (its JSON). */
function config(): Config {
  if (!cached) {
    const { timezone, folders: f, daily_format, daily_refused, daily_from, reply, voice: v, conversations } = JSON.parse(askConfig()) as Printed
    cached = {
      timezone,
      folders: { daily: f.daily, dailyTemplate: f.daily_template, jobs: f.jobs, dms: f.dms, attachments: f.attachments, reading: f.reading },
      daily: { format: daily_format, refused: daily_refused, from: daily_from },
      reply,
      conversations,
      voice: { taskWords: v.task_words, pricePerHour: v.price_per_hour, keywords: v.keywords, languages: v.languages, provider: v.provider },
    }
  }
  return cached
}

/** What threads and DMs may do in the notes (nocha.toml's [conversations]). */
export const conversationRules = (): ConversationRules => config().conversations

/** Voice capture's settings (nocha.toml's [voice]). */
export const voiceSettings = (): VoiceSettings => config().voice

/** Who turns speech into text from now on (voice-key.server.ts wrote it in nocha.toml). */
export const setVoiceProvider = (id: string) => void (config().voice.provider = id)

/** The time zone chosen in Settings → Profile (nocha.toml's `timezone`), '' for the install's. */
export const chosenTimeZone = (): string => config().timezone

/** The same as it's in the file now. */
export const readTimeZone = (): string => askConfig('timezone').trim()

/** The one in use, by the name it was chosen by (Node has old ones for some: Asia/Calcutta). */
export const timeZone = () => process.env.TZ || new Intl.DateTimeFormat().resolvedOptions().timeZone

/** nocha.toml changed: whether it still can be read (throws what's wrong), without using it before the restart. */
export const checkConfig = () => void askConfig()

/** The vault's folders (nocha.toml's [folders]). */
export const folders = (): Folders => config().folders

/** How daily notes are named (nocha.toml's folders.daily_format, else Obsidian's). */
export const dailyNaming = (): DailyNaming => config().daily

/**
 * The command that answers my replies in threads (nocha.toml's `reply`, default bin/nocha-reply), with
 * `start <unit> <max-seconds> <spec>`, `stop <unit>` and `running <unit>`; null when there's none:
 * then Nocha is a plain inbox (no bot answers, no DMs, no Schedule).
 */
export const replyCommand = (): string | null => config().reply || null
