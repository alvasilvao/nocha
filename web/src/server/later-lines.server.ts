// The lines tagged #later that have a link: what each change to a note keeps (note-changes.server.ts), so that
// later-tags.server.ts knows whose change tagged it. Server only.
import { inlineTags, tagKey } from '#/lib/tags'

export const LATER = 'later'

export function laterLines(body: string): string[] {
  if (!/#later/i.test(body)) return []
  const found = new Set<string>()
  for (const { tag, at } of inlineTags(body)) {
    if (tagKey(tag) !== LATER) continue
    const end = body.indexOf('\n', at)
    const line = body.slice(body.lastIndexOf('\n', at) + 1, end < 0 ? undefined : end).trim()
    if (line.includes('http')) found.add(line)
  }
  return [...found]
}
