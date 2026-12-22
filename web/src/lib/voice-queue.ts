// Captures (spoken or typed) waiting to be sent, kept in the browser (IndexedDB) until Nocha has saved them,
// so a thought recorded with no connection isn't lost. Browser only.
import { idbStore } from '#/lib/idb'

// append: words meant for a note's cursor, added to the end of that note (noteId) when sent.
// note: from before the Note button went; sent as today. claude: a question for the default agent, in its DM.
// Either a recording (wav) or words typed or already written out (text).
export type Pending = { id?: number; wav?: Blob; text?: string; to: 'today' | 'note' | 'task' | 'append' | 'claude'; at: number; noteId?: string; title?: string }

const run = idbStore('nocha-voice', 'captures')

export const addPending = (p: Pending) => run('readwrite', (s) => s.add(p)) as Promise<number>
export const allPending = () => run('readonly', (s) => s.getAll()) as Promise<Pending[]>
export const removePending = (id: number) => run('readwrite', (s) => s.delete(id))
