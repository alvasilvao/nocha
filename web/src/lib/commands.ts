// Slash commands in a reply box or the ask box (components/Composer.tsx): a line that
// starts with /todo, /note, /remind, /run, /ask or /help does that instead of being sent.
// Reading what's typed and the times /remind takes are here (no server); doing them: components/slash.ts.

export type CommandName = 'todo' | 'note' | 'save' | 'remind' | 'run' | 'new' | 'ask' | 'help'

export type Command = {
  name: CommandName
  args: string // what follows it, as shown in the menu
  what: string
  /** Only in a thread (it's about the thread's post). */
  thread?: boolean
  /** Only when something runs jobs and answers (nocha.toml's reply). */
  runner?: boolean
}

export const COMMANDS: Command[] = [
  { name: 'todo', args: '<what>', what: 'Add a to-do (with a day and time, 14:00 dentist 📅 2026-12-20, as on To-do)' },
  { name: 'note', args: '<text>', what: 'Add a line to today’s Log' },
  { name: 'save', args: '', what: 'Save this post as a note, in Saved/', thread: true },
  { name: 'remind', args: '<when>', what: 'Bring this post back: 30m, 2h, tonight, tomorrow 9, mon, 18:00', thread: true },
  { name: 'run', args: '<job>', what: 'Run a job now', runner: true },
  { name: 'new', args: '<what it should do>', what: 'Have Nocha set up a job, in your direct messages', runner: true },
  { name: 'ask', args: '<question>', what: 'Ask Nocha, in your direct messages', runner: true },
  { name: 'help', args: '', what: 'Every command' },
]

export type Where = { thread: boolean; runner: boolean }

const usable = (c: Command, w: Where) => (!c.thread || w.thread) && (!c.runner || w.runner)

/** The commands that fit here. */
export const commandsFor = (w: Where) => COMMANDS.filter((c) => usable(c, w))

/** What's typed as a command: `/name rest`. Null when it isn't one (or the name is unknown here). */
export function parseCommand(text: string, w: Where): { command: Command; arg: string } | null {
  const m = /^\/([a-z]+)(?:\s+([\s\S]*))?$/i.exec(text.trim())
  if (!m) return null
  const command = COMMANDS.find((c) => c.name === m[1].toLowerCase())
  if (!command || !usable(command, w)) return null
  return { command, arg: (m[2] ?? '').trim() }
}

/**
 * The menu over the box while a command's name is being typed: `/` alone shows them all, `/re`
 * the ones starting so. Gone once a space follows the name, or for text that isn't a command.
 */
export function suggestions(text: string, w: Where): Command[] {
  const m = /^\/([a-z]*)$/i.exec(text)
  if (!m) return []
  const typed = m[1].toLowerCase()
  return commandsFor(w).filter((c) => c.name.startsWith(typed))
}

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']

/** "9", "9am", "9:30", "21:15", "9pm" → [hour, minute]; null if it isn't a time. */
function clock(s: string): [number, number] | null {
  const m = /^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?$/.exec(s)
  if (!m) return null
  let h = Number(m[1])
  const min = Number(m[2] ?? 0)
  if (m[3] === 'pm' && h < 12) h += 12
  if (m[3] === 'am' && h === 12) h = 0
  return h < 24 && min < 60 ? [h, min] : null
}

const at = (d: Date, h: number, m = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m).getTime()

/**
 * When `/remind <when>` means, in the device's time: `30m`, `2h`, `1d` (`in 2 hours`), `18:00` or
 * `6pm` (today, or tomorrow once past), `tonight`/`this evening` (18:00), `tomorrow` (08:00, or
 * `tomorrow 9`), a weekday (`mon`, `friday 14:00`; 08:00, the next one), `next week` (Monday 08:00).
 * Null when it can't be read.
 */
export function parseWhen(raw: string, now = new Date()): number | null {
  const s = raw.toLowerCase().trim().replace(/^in\s+/, '').replace(/\s+/g, ' ')
  if (!s) return null
  const rel = /^(\d+(?:\.\d+)?)\s*(m|min|mins|minutes?|h|hr|hrs|hours?|d|days?|w|weeks?)$/.exec(s)
  if (rel) {
    const n = Number(rel[1])
    const unit = rel[2][0]
    const ms = unit === 'm' ? 60_000 : unit === 'h' ? 3_600_000 : unit === 'd' ? 86_400_000 : 7 * 86_400_000
    return n > 0 ? now.getTime() + Math.round(n * ms) : null
  }
  if (s === 'tonight' || s === 'this evening' || s === 'evening') {
    const t = at(now, 18)
    return t > now.getTime() ? t : null
  }
  const time = clock(s)
  if (time) {
    const t = at(now, ...time)
    return t > now.getTime() ? t : t + 86_400_000
  }
  if (s === 'next week') {
    const d = new Date(now)
    d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7))
    return at(d, 8)
  }
  const [first, ...rest] = s.split(' ')
  const restTime = rest.length ? clock(rest.join(' ')) : ([8, 0] as [number, number])
  if (!restTime) return null
  if (first === 'tomorrow') {
    const d = new Date(now)
    d.setDate(d.getDate() + 1)
    return at(d, ...restTime)
  }
  const day = DAYS.findIndex((x) => first.startsWith(x) && (first === x || first.length > 3))
  if (day >= 0) {
    const d = new Date(now)
    d.setDate(d.getDate() + ((day - d.getDay() + 7) % 7 || 7))
    return at(d, ...restTime)
  }
  return null
}
