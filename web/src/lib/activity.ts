// The Activity page's numbers and its grid (routes/activity.{-$day}.tsx; server/activity.server.ts has the days).
import { addDays, mondayOf } from '#/lib/calendar'
import { ymd } from '#/lib/dates'

export type DayCounts = { day: string; noteWords: number; notes: number; messageWords: number; messages: number; todos: number }

export type DayActivity = {
  day: string
  /** `words` null: from before words were counted. `there`: false, deleted since. */
  notes: { id: string; title: string; folder: string; there: boolean; time: string; words: number | null; pasted: number }[]
  messages: { id: number; text: string; where: string; time: string; words: number; pasted: number }[]
  todos: { text: string; noteId: string; source: string }[]
  /** By jobs and agents: shown, never counted as mine. */
  posts: { id: number; text: string; where: string; time: string }[]
  answers: number
  dictatedMs: number
}

export const SHOWS = { all: 'All', notes: 'Notes', messages: 'Messages' } as const
export type Show = keyof typeof SHOWS

export const wordsIn = (d: DayCounts, show: Show) => (show === 'messages' ? 0 : d.noteWords) + (show === 'notes' ? 0 : d.messageWords)

/** Whether anything was done that day, words or not: a to-do ticked, a small edit. */
const anyIn = (d: DayCounts, show: Show) =>
  show === 'notes' ? d.notes > 0 : show === 'messages' ? d.messages > 0 : d.notes + d.messages + d.todos > 0

/** Words a day has from each shade on. Fixed, so a colour means the same in every year. */
export const SHADES = [0, 100, 500, 1500] as const

/** 0: nothing that day; 1 to 4: its shade. */
export function shadeOf(d: DayCounts | undefined, show: Show) {
  if (!d || !anyIn(d, show)) return 0
  const words = wordsIn(d, show)
  return SHADES.filter((from) => words >= from).length
}

export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`

/** "640 words · 12 notes · 9 messages · 3 to-dos done". */
export function factsOf(d: DayCounts | undefined, show: Show) {
  if (!d || !anyIn(d, show)) return 'Nothing'
  const words = wordsIn(d, show)
  return [
    words && count(words, 'word'),
    show !== 'messages' && d.notes && count(d.notes, 'note'),
    show !== 'notes' && d.messages && count(d.messages, 'message'),
    show === 'all' && d.todos && `${count(d.todos, 'to-do')} done`,
  ]
    .filter(Boolean)
    .join(' · ')
}

const WEEKS = 53

/** The year up to today, a column a week, Monday first. The last one stops at today. */
export function weeksTo(today: string) {
  const [y, m, d] = today.split('-').map(Number)
  const first = addDays(mondayOf(new Date(y, m - 1, d)), -7 * (WEEKS - 1))
  return Array.from({ length: WEEKS }, (_, w) =>
    Array.from({ length: 7 }, (_, i) => ymd(addDays(first, w * 7 + i))).filter((day) => day <= today),
  )
}

/** The day `n` days after (before, below 0). */
export function dayPlus(day: string, n: number) {
  const [y, m, d] = day.split('-').map(Number)
  return ymd(addDays(new Date(y, m - 1, d), n))
}
