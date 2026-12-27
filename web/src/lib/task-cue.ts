// A to-do word at the start of what's jotted down ("task", "tasks"…; nocha.toml's [voice] task_words) makes it
// a to-do. Shared by the server (Today) and the page (Insert into today's note).
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** What finds one; null: no words, no cue. */
export const taskCuePattern = (words: string[]) =>
  words.length
    ? new RegExp(`^\\s*(?:${words.map((w) => escapeRe(w.trim()) + 's?').join('|')})(?![\\p{L}\\p{N}])[\\s,.:;!¡-]*(.*)$`, 'isu')
    : null

/**
 * A capture that starts with a to-do word is a to-do: the rest, without the word. Muse may write "Task:",
 * "Task," or "Tasks"; null when there's no cue (or nothing after it).
 */
export function afterTaskCue(text: string, cue: RegExp | null) {
  const m = cue?.exec(text)
  if (!m || !m[1].trim()) return null
  const rest = m[1].trim()
  return rest[0].toUpperCase() + rest.slice(1)
}
