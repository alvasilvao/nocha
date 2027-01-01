// Settings → Instructions: what Nocha's answers follow in my notes. Mine, when I changed them: the data
// folder's instructions.md (or the vault's AGENTS.md, if that's the one there), which only I may write. Else Nocha's default
// (lib/default-instructions.md), with no file made, so an update's better ones reach whoever never changed them.
// In the data folder's state/instructions/: base.md, the default as it was when I changed it (to say when Nocha has
// a new one), and last.md, my text from before a reset (for its Undo). Server only.
import fs from 'node:fs'
import path from 'node:path'
import { hashOf } from '#/server/hash.server'
import { checkInVault, NOTES_DIR } from '#/server/notes.server'
import { defaultInstructions, ROOT } from '#/server/paths.server'

export const MAX_INSTRUCTIONS = 30_000
/** Named as it's seen from the notes folder, where the data folder is .nocha/. */
const OURS = path.join('.nocha', 'instructions.md')
const KEPT = path.join(ROOT, 'state', 'instructions')
const BASE = path.join(KEPT, 'base.md')
const LAST = path.join(KEPT, 'last.md')

export type Instructions = {
  text: string
  /** The text's version: a save says which one it changes. */
  hash: string
  /** Mine: its file, from the notes folder. null: Nocha's default. */
  file: string | null
  /** The vault has another one, which is followed too. */
  also: string | null
  /** Mine, and Nocha's default is another one than when I changed it: the new one. */
  newDefault: string | null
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
const fileAt = (rel: string) => {
  if (rel !== OURS) return checkInVault(path.join(NOTES_DIR, rel))
  const file = path.join(ROOT, 'instructions.md')
  if (fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`${OURS} is a link`)
  return file
}

export function instructions(): Instructions {
  const there = [OURS, 'AGENTS.md'].flatMap((file) => {
    const text = read(fileAt(file))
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
  write(fileAt(now.file ?? OURS), `${text.trimEnd()}\n`)
  return instructions()
}

/** Back to Nocha's default: my file goes, its text kept for Undo. */
export function resetInstructions(hash: string): Instructions {
  const now = unchanged(hash)
  if (now.file) {
    write(LAST, now.text)
    fs.rmSync(fileAt(now.file))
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
