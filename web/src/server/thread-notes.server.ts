// A thread's note, next to its post's: Jobs/Football/Threads/2026-12-14.md for
// Jobs/Football/2026-12-14.md (a subfolder of a channel's folder isn't a channel). Nocha only appends to
// it; edits there don't come back. The thread itself: threads.server.ts. Server only.
import { stmt } from './db.server'
import { asAuthor } from './note-changes.server'
import { appendNote, isChannelFolder } from './notes.server'
import { metaOf, replyRow } from './threads.server'
import { hm, ymd } from '#/lib/dates'

const THREADS_FOLDER = 'Threads'

/** The thread note of a post's note: 'Jobs/Football/2026-12-14' → 'Jobs/Football/Threads/2026-12-14'. */
export function threadNoteOf(postNoteId: string) {
  const slash = postNoteId.lastIndexOf('/')
  return `${postNoteId.slice(0, slash)}/${THREADS_FOLDER}/${postNoteId.slice(slash + 1)}`
}

/** The post's note a thread note belongs to, or null if it isn't one. */
export function postNoteOfThreadNote(noteId: string) {
  const parts = noteId.split('/')
  if (parts.length < 3 || parts[parts.length - 2] !== THREADS_FOLDER) return null
  const folder = parts.slice(0, -2).join('/')
  return isChannelFolder(folder) ? `${folder}/${parts[parts.length - 1]}` : null
}

const stamp = (t: number) => `${ymd(new Date(t))} ${hm(new Date(t))}`

/**
 * Appends a reply (or answer) to its thread's note, made on the first one. Posts without a note
 * (a plain message) have no thread note. Called by postMessage for every message in a thread;
 * never throws (the reply is stored either way). An answer of an agent asked with @ is only linked: it
 * may quote any of my notes, and jobs with the web read thread notes (Study/…/Threads).
 */
export function appendToThreadNote(messageId: number) {
  try {
    const m = replyRow(messageId)
    if (!m?.thread_id) return
    const postNote = stmt('SELECT note_id FROM messages WHERE id = ?', true).get(m.thread_id) as string | null | undefined
    if (!postNote) return
    const who = `${m.author_icon ? `${m.author_icon} ` : ''}${m.author_name}`
    const text = m.author !== 'me' && metaOf(m.meta).mention !== undefined ? `(Asked with @: [the answer](/messages/${m.id}) is in Nocha.)` : m.body.trim()
    // The thread's note gets the reply's author (me, or the job answering).
    asAuthor(m.author, m.author === 'me' ? 'nocha' : 'reply', () =>
      appendNote(threadNoteOf(postNote), `\n**${who}** · ${stamp(m.created_at)}\n\n${text}\n`, () => `Thread on [[${postNote}]]\n`),
    )
  } catch (e) {
    console.error('thread note:', e)
  }
}
