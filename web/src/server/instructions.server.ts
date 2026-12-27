// Settings → Instructions: what Nocha's answers follow in my notes. Mine, when I changed them: the vault's
// .claude/AGENTS.md (or its AGENTS.md, if that's the one there), which only I may write. Else Nocha's default
// (lib/default-instructions.md), with no file made, so an update's better ones reach whoever never changed them.
// In the data folder's state/instructions/: base.md, the default as it was when I changed it (to say when Nocha has
// a new one), and last.md, my text from before a reset (to bring it back). Server only.
import fs from 'node:fs'
import path from 'node:path'
import { hashOf } from '#/server/hash.server'
import { checkInVault, NOTES_DIR } from '#/server/notes.server'
import { defaultInstructions, ROOT } from '#/server/paths.server'

export const MAX_INSTRUCTIONS = 30_000
const OURS = path.join('.claude', 'AGENTS.md')
const KEPT = path.join(ROOT, 'state', 'instructions')
const BASE = path.join(KEPT, 'base.md')
const LAST = path.join(KEPT, 'last.md')

export type Instructions = {
  text: string
  /** The text's version: a save says which one it changes. */
  hash: string
  /** Mine: its file in the vault. null: Nocha's default. */
  file: string | null
  /** The vault has another one, which is followed too. */
  also: string | null
  /** Mine, and Nocha's default is another one than when I changed it: the new one. */
  newDefault: string | null
  /** On the default, with my earlier text kept. */
  canRestore: boolean
}

const read = (file: string) => {
  try {
    return fs.readFileSync(file, 'utf8')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw e
  }
}
const write = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, text)
  fs.renameSync(tmp, file)
}
const inVault = (rel: string) => checkInVault(path.join(NOTES_DIR, rel))

export function instructions(): Instructions {
  const there = [OURS, 'AGENTS.md'].flatMap((file) => {
    const text = read(inVault(file))
    return text === null ? [] : [{ file, text }]
  })
  const standard = defaultInstructions()
  const mine = there.at(0)
  const text = mine?.text ?? standard
  const base = mine ? read(BASE) : null
  return {
    text,
    hash: hashOf(text),
    file: mine?.file ?? null,
    also: there.at(1)?.file ?? null,
    newDefault: base !== null && base !== standard ? standard : null,
    canRestore: !mine && fs.existsSync(LAST),
  }
}

/** What's there now, if it's still the text the page showed: another device, or an editor, may have changed it. */
function unchanged(hash: string) {
  const now = instructions()
  if (now.hash !== hash) throw new Error('They changed somewhere else in the meantime. Copy your text, then open this page again')
  return now
}

export function saveInstructions(text: string, hash: string): Instructions {
  if (!text.trim()) throw new Error('They’re empty. To go back to Nocha’s, use Reset to default')
  if (text.length > MAX_INSTRUCTIONS) throw new Error(`They’re too long: at most ${MAX_INSTRUCTIONS} characters`)
  const now = unchanged(hash)
  if (!now.file) write(BASE, now.text)
  write(inVault(now.file ?? OURS), `${text.trimEnd()}\n`)
  return instructions()
}

/** Back to Nocha's default: my file goes, its text kept to bring back. */
export function resetInstructions(hash: string): Instructions {
  const now = unchanged(hash)
  if (now.file) {
    write(LAST, now.text)
    fs.rmSync(inVault(now.file))
    fs.rmSync(BASE, { force: true })
  }
  return instructions()
}

/** My text from before the reset, again. */
export function restoreInstructions(): Instructions {
  const text = read(LAST)
  if (text === null) throw new Error('There’s no earlier text of yours')
  const now = instructions()
  if (now.file) throw new Error('You already have your own')
  return saveInstructions(text, now.hash)
}

/** I've seen Nocha's new default and keep mine. */
export function keepInstructions(): Instructions {
  if (instructions().file) write(BASE, defaultInstructions())
  return instructions()
}
