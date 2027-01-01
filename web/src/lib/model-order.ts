const VERSION = /\d+(?:[.-]\d+)*/
const kind = (id: string) => id.replace(VERSION, '')
const version = (id: string) => (VERSION.exec(id)?.[0] ?? '').split(/[.-]/).map(Number)
const newerFirst = (a: string, b: string) => {
  const [x, y] = [version(a), version(b)]
  return y[0]! - x[0]! || (y[1] ?? 0) - (x[1] ?? 0)
}

/** The kind a new sign-in starts on, its newest. ChatGPT: Sol, good without using a plan up as Astra does.
 * Claude: Sonnet, as a key is paid per use. The others: their first. */
const START: Record<string, string> = { 'openai-codex': 'gpt--sol', anthropic: 'claude-sonnet-' }
export const startsOn = (provider: string, ids: string[]) =>
  ids.filter((id) => kind(id) === START[provider]).sort(newerFirst)[0] ?? ids[0]

/** The best first: kind by kind (astra, sol…; fable, opus…), the one whose newest costs most first, and in
 * each the newest first. By price alone, an old version that cost more would come before the new one. */
export function bestFirst(ids: string[], prices: Record<string, [number, number]> = {}) {
  const kinds = new Map<string, string[]>()
  for (const id of ids) kinds.set(kind(id), [...(kinds.get(kind(id)) ?? []), id])
  const cost = (id: string) => prices[id]?.[1] ?? 0
  return [...kinds.values()]
    .map((k) => k.sort(newerFirst))
    .sort((a, b) => cost(b[0]!) - cost(a[0]!))
    .flat()
}
