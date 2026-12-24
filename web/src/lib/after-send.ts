// A box stays open to write in while what it held is being sent: only what was sent leaves it.

/** What stays in the box once `sent` went out: what was added to it meanwhile. If the words sent aren't in one
 * piece any more (changed meanwhile), all of it stays: better twice than lost. */
export function afterSend(now: string, sent: string) {
  const t = now.trim()
  const s = sent.trim()
  if (!s) return now
  if (t.startsWith(s)) return t.slice(s.length).trimStart()
  if (t.endsWith(s)) return t.slice(0, -s.length).trimEnd()
  return now
}

/** The box when sending failed after it was emptied: what was said, then what was written since. */
export const unsent = (now: string, said: string) => (now.trim() ? `${said}\n${now}` : said)
