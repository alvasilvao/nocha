// Lines of a note's lists, for the editor's live preview (components/live-preview.ts): where a
// ticked to-do goes and which empty items are hidden.
// Lines are 0-based indexes into the note's text split on '\n'. Only top-level items (no indent)
// are moved; nested lists are left as they are.

const TOP_ITEM = /^(?:[-*+]|\d+[.)]) /
const DONE_TASK = /^(?:[-*+]|\d+[.)]) (?:\[[xX-]\]|\([xX]\)) *\S/
const EMPTY_ITEM = /^\s*(?:[-*+]|\d+[.)])(?: (?:\[[ xX/-]\]|\([ xX]\)))?\s*$/

const isTopItem = (line: string) => TOP_ITEM.test(line)
const isDoneTask = (line: string) => DONE_TASK.test(line)
/** `- `, `- [ ]`, `1.`: an item with nothing written in it yet. */
export const isEmptyItem = (line: string) => EMPTY_ITEM.test(line)

/** The last line of the top-level list that line `i` is in. */
function listEnd(lines: string[], i: number) {
  let end = i
  while (end + 1 < lines.length && isTopItem(lines[end + 1])) end++
  return end
}

/**
 * Where a to-do just ticked on line `i` moves to: after the list's last item, so the open ones
 * stay together on top and the done ones gather at the end. null to leave it where it is: no open
 * item after it, or it has nested lines under it (they'd be left behind).
 */
export function doneTarget(lines: string[], i: number): number | null {
  if (!isTopItem(lines[i]) || /^\s+\S/.test(lines[i + 1] ?? '')) return null
  const end = listEnd(lines, i)
  for (let k = i + 1; k <= end; k++) if (!isDoneTask(lines[k]) && !isEmptyItem(lines[k])) return end
  return null
}
