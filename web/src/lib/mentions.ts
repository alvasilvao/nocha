// @agent in a reply (components/Thread.tsx): who is asked, and the menu while a name is typed. The
// agent named answers that reply in the thread, instead of the one that wrote the post
// (server/mentions.server.ts). Shared by the pages and the server.

export type Mentionable = { id: string; label: string; icon: string }

/** What may come before an @ that names someone: not a letter (an address, me@tutor.com). */
const BEFORE = /[\s([{"'“‘*_]/
/** What can't come right after a name: it would be another word (@tutorial, @tutor-like, @tutor.com). */
const GOES_ON = /^(?:[\p{L}\p{N}_]|[-.][\p{L}\p{N}])/u

/** The agents named with @ in a reply, by id, each once. Not in quotes (`> …`) or code. */
export function mentionedAgents(text: string, agents: Mentionable[]): string[] {
  // The longest names first: "@Tutor Two" is not @Tutor.
  const names = agents
    .flatMap((a) => [...new Set([a.label.toLowerCase(), a.id])].map((name) => ({ name, id: a.id })))
    .filter((n) => n.name)
    .sort((a, b) => b.name.length - a.name.length)
  const found = new Set<string>()
  let fence = false
  for (const raw of text.split('\n')) {
    if (/^\s*(```|~~~)/.test(raw)) {
      fence = !fence
      continue
    }
    if (fence || /^\s*>/.test(raw)) continue
    const line = raw.replace(/`[^`]*`/g, (code) => ' '.repeat(code.length))
    for (let i = line.indexOf('@'); i >= 0; i = line.indexOf('@', i + 1)) {
      if (i > 0 && !BEFORE.test(line[i - 1])) continue
      const rest = line.slice(i + 1)
      const hit = names.find((n) => rest.slice(0, n.name.length).toLowerCase() === n.name && !GOES_ON.test(rest.slice(n.name.length)))
      if (hit) found.add(hit.id)
    }
  }
  return [...found]
}

/** While `@na` is typed right before the cursor: the agents it could be, and where the @ is. Null otherwise. */
export function mentionMenu(text: string, cursor: number, agents: Mentionable[]): { from: number; agents: Mentionable[] } | null {
  const m = /(?:^|[\s([{"'“‘*_])@([^\s@]*)$/u.exec(text.slice(0, cursor))
  if (!m) return null
  const typed = m[1].toLowerCase()
  const fits = agents.filter((a) => a.label.toLowerCase().startsWith(typed) || a.id.startsWith(typed))
  return fits.length ? { from: cursor - m[1].length - 1, agents: fits } : null
}
