// A job's post under its day's line ("Today") needn't say the day again: "Picks — Sunday 2026-12-27" is "Picks".
import { ymd } from '#/lib/dates'

/** The day a post is about: its note's, if it's named by one, or when it was made. */
export const postDay = (p: { noteId?: string | null; createdAt: number }) => /(?:^|\/)(\d{4}-\d{2}-\d{2})[^/]*$/.exec(p.noteId ?? '')?.[1] ?? ymd(new Date(p.createdAt))

/** The name of a note that isn't named by a day ('Italian/Vocabulary': Vocabulary), or null. */
export function standingName(noteId: string) {
  const name = noteId.slice(noteId.lastIndexOf('/') + 1)
  return /^\d{4}-\d{2}-\d{2}/.test(name) ? null : name
}

/**
 * A title (text, or a heading's HTML) without `day` at its end. A title that's only the day keeps the
 * weekday ("☀️ Sunday"); another day's date stays, as it says something.
 */
export function withoutDay(title: string, day: string) {
  const m = /^([\s\S]*?)\s*((?:<\/[^>]+>\s*)*)$/.exec(title)!
  if (!m[1].endsWith(day)) return title
  const rest = m[1].slice(0, -day.length).trimEnd()
  const short = rest.replace(/\s+[—–-](?:\s+\p{L}+,?)?$/u, '').replace(/[\s,—–-]+$/, '')
  return /\p{L}/u.test(short.replace(/<[^>]*>/g, '')) ? short + m[2] : title
}
