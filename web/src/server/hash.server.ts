// A short content hash for notes (versions, conflicts, change tracking). Server only.
import { createHash } from 'node:crypto'

export const hashOf = (s: string) => createHash('sha1').update(s).digest('hex').slice(0, 16)
