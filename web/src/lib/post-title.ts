// What notes are called in lists, and posts without their day.
// A job's post under its day's line ("Today") needn't say the day again: "Picks — Sunday 2026-12-27" is "Picks".
import { dayNamed } from '#/lib/daily-name'
import { isDay, shortDay, ymd } from '#/lib/dates'

const nameOf = (id: string) => id.slice(id.lastIndexOf('/') + 1)

/** The day a post is about: its note's, if it's named by one, or when it was made. */
export const postDay = (p: { noteId?: string | null; createdAt: number }) =>
  dayNamed(nameOf(p.noteId ?? '')) ?? /(?:^|\/)(\d{4}-\d{2}-\d{2})[^/]*$/.exec(p.noteId ?? '')?.[1] ?? ymd(new Date(p.createdAt))

/**
 * A note's name (or its id's) for people, in any list: one named by a day says the day as everything else does,
 * "Tue 29 Dec", and "Ride, Tue 29 Dec" for "2026-12-29 Ride". Its [[links]] and Rename keep the name it has.
 */
export function noteName(titleOrId: string) {
  const name = nameOf(titleOrId)
  const whole = dayNamed(name)
  if (whole) return shortDay(whole)
  const day = name.slice(0, 10)
  if (!isDay(day) || (name.length > 10 && name[10] !== ' ')) return name
  const rest = name.slice(10).replace(/^[\s—–-]+/, '')
  return rest ? `${rest}, ${shortDay(day)}` : shortDay(day)
}

/** What finds a note by name in a list: the name shown, and the one it has. */
export const findable = (title: string) => `${noteName(title)} ${title}`

/** The name of a note that isn't named by a day ('Italian/Vocabulary': Vocabulary), or null. */
export function standingName(noteId: string) {
  const name = nameOf(noteId)
  return /^\d{4}-\d{2}-\d{2}/.test(name) || dayNamed(name) ? null : name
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
