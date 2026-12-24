// A short content hash for notes (versions, conflicts, change tracking). Server only.
import { createHash } from 'node:crypto'

export const hashOf = (s: string) => createHash('sha1').update(s).digest('hex').slice(0, 16)

let lastStamp = 0
/**
 * When a note's text was read or saved, to order versions of it (lib/note-version.ts): the time in
 * ms, but never the same twice, so what was read after a save always says so.
 */
export const readStamp = () => (lastStamp = Math.max(Date.now(), lastStamp + 1))
