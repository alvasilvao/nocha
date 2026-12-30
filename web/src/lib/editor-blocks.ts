// What the editor's "/" menu and the phone's button bar do to a line (components/editor-actions.ts),
// and the checklist's syntax: `- ( ) milk`, ticked `- (x) milk`. A checklist's box ticks in the note
// only; `- [ ]` is a to-do (server/todos.server.ts).

/** `- ( ) text`: its start up to `(`, the mark, `)` and the space, the words. */
export const CHECK_ITEM = /^(\s*(?:[-*+]|\d+[.)])\s+\()([ xX])(\)(?:\s+|$))(.*)$/

export type BlockKind = 'todo' | 'check' | 'bullet' | 'number' | 'heading' | 'quote'

const PREFIX: Record<BlockKind, string> = { todo: '- [ ] ', check: '- ( ) ', bullet: '- ', number: '1. ', heading: '## ', quote: '> ' }

/** A line's indent, its marker if it has one, and its words. */
const LINE = /^(\s*)((?:[-*+]|\d+[.)])(?:\s+(?:\[[ xX/-]\]|\([ xX]\)))?(?:\s+|$)|#{1,6}(?:\s+|$)|>\s?)?(.*)$/

function kindOf(marker: string): BlockKind | null {
  if (!marker) return null
  if (marker.startsWith('#')) return 'heading'
  if (marker.startsWith('>')) return 'quote'
  if (marker.includes('[')) return 'todo'
  if (marker.includes('(')) return 'check'
  return /^\d/.test(marker) ? 'number' : 'bullet'
}

/** The line as that kind, in place of what it was; `toggle`: back to plain if it's that already. */
export function setBlock(line: string, kind: BlockKind, toggle = false) {
  const [, indent, marker = '', words] = LINE.exec(line)!
  if (toggle && kindOf(marker) === kind) return indent + words
  // A heading or quote starts its line; a list item keeps its depth.
  return (kind === 'heading' || kind === 'quote' ? '' : indent) + PREFIX[kind] + words
}

/** A to-do in progress or cancelled (lib/todo-fields.ts), which markdown doesn't know as one: parts as CHECK_ITEM's. */
export const STATUS_ITEM = /^(\s*(?:[-*+]|\d+[.)])\s+\[)([/-])(\](?:\s+|$))(.*)$/

/**
 * Enter in a checklist item, or a to-do that's a STATUS_ITEM (markdown's own Enter doesn't know them): what the next line starts with,
 * '' to end the list (the item was empty), or null if the line isn't one.
 */
export function nextCheckItem(line: string) {
  const m = CHECK_ITEM.exec(line) ?? STATUS_ITEM.exec(line)
  if (!m) return null
  return m[4].trim() ? m[1].replace(/\d+(?=[.)])/, (n) => String(Number(n) + 1)) + ` ${m[3][0]} ` : ''
}
