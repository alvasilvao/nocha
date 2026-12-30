/** Claude Code's short names: each is always the latest of its kind. Offered only where the numbered ones
 * aren't known (pi can't load); one chosen before stays. */
export const CLAUDE_MODELS = ['fable', 'opus', 'sonnet', 'haiku']

const VERSION = /\d+(?:[.-]\d+)*/
const kind = (id: string) => id.replace(VERSION, '')
const version = (id: string) => (VERSION.exec(id)?.[0] ?? '').split(/[.-]/).map(Number)
const newerFirst = (a: string, b: string) => {
  const [x, y] = [version(a), version(b)]
  return y[0]! - x[0]! || (y[1] ?? 0) - (x[1] ?? 0)
}

/** The model a new sign-in starts on. ChatGPT: the newest Sol, good without using a plan up as Astra does. */
export const startsOn = (provider: string, ids: string[]) =>
  (provider === 'openai-codex' ? ids.filter((id) => kind(id) === 'gpt--sol').sort(newerFirst)[0] : undefined) ?? ids[0]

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
