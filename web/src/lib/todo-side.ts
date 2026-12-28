// A to-do beside the page (components/TodoSide.tsx), as ?side=todo:<line>:<its note's id, escaped: a # would end it>.
const SIDE = 'todo:'

/** ?side for a to-do, and back (null: it's something else's). */
export const todoSide = (noteId: string, line: number) => `${SIDE}${line}:${encodeURIComponent(noteId)}`
export function sideTodo(side: string): { noteId: string; line: number } | null {
  const m = side.startsWith(SIDE) ? /^(\d{1,9}):(.+)$/.exec(side.slice(SIDE.length)) : null
  if (!m) return null
  try {
    return { noteId: decodeURIComponent(m[2]), line: Number(m[1]) }
  } catch {
    return null
  }
}
