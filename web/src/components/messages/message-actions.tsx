// The lines of a message's menu (MessageMenu.tsx), and what was pressed to open it.
import { AlarmClock, BookOpen, Copy, ExternalLink, FileDown, Link2, ListChecks, ListTodo, MessageSquare, NotebookText, Quote, TextSelect } from 'lucide-react'
import { whenLabel } from '#/components/MessageMenu'
import type { MenuAction } from '#/components/MessageMenu'
import { askQuote } from '#/components/QuoteSelection'
import type { MessageChanges } from '#/components/messages/use-message-changes'
import type { Message } from '#/functions/messages'
import { copy } from '#/lib/copy'
import type { QuoteSource } from '#/lib/quote'

/** A line of the page's own: Mark unread, Hide. */
export type MessageAction = { label: string; onSelect: () => void; destructive?: boolean; icon?: React.ReactNode }

/** What was pressed: a link, an item (its title), selected text (`quote`: a right-click on a selection), and
 *  where, with a mouse (null: a finger). */
export type Pressed = { link: string | null; item: string | null; at: { x: number; y: number } | null; quote: string | null }

export const domain = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/**
 * The item a pressed element belongs to: the text of the `###` heading it is under (or is),
 * without its "3 · " number. Null outside an item (the title, a `##` section's intro).
 */
export function itemTitle(target: Element | null) {
  const md = target?.closest('.md')
  if (!target || !md) return null
  // The pressed element's top-level block in the message, then back up to its heading.
  let block: Element | null = target
  while (block && block.parentElement !== md) block = block.parentElement
  for (let b = block; b; b = b.previousElementSibling) {
    // (Without the 💬 that use-item-reply-buttons.ts adds to items of posts that take replies.)
    if (b.tagName === 'H3') return b.textContent?.replace(/💬\s*$/, '').replace(/^\s*\d+\s*·\s*/, '').trim() || null
    if (b.tagName === 'H1' || b.tagName === 'H2') return null
  }
  return null
}

/** The menu's lines, and the name of what was pressed, when it's a link or an item. */
export function messageMenu({
  m,
  menu,
  changes: { todo, changeTodo, savedUrls, changeReadLater, reminder, saveNote },
  actions,
  editable,
  quoteFrom,
  onOpenThread,
  copyText,
  selectText,
  openAsNote,
}: {
  m: Message
  menu: Pressed | null
  changes: MessageChanges
  /** The page's own lines, last. */
  actions: MessageAction[]
  editable: boolean
  quoteFrom: QuoteSource
  onOpenThread?: (item?: string) => void
  copyText: () => void
  selectText: () => void
  openAsNote: (noteId: string) => void
}): { actions: MenuAction[]; pressedName: string | undefined } {
  const pressedItem = menu?.item ?? null
  const pressedLink = menu?.link ?? null
  const quote = menu?.quote ?? null
  // First, what was pressed: its own lines, under its name (a link inside an item: the link's,
  // then the item's). Then the message's, always in the same order, so they stay where the thumb
  // knows them; a line that went up to the pressed thing's group leaves this list.
  const linkGroup = pressedLink ? domain(pressedLink) : undefined
  const itemGroup = pressedItem ? `“${pressedItem}”` : undefined
  const quoteGroup = quote ? 'Selected text' : undefined
  const pressedActions: MenuAction[] = [
    ...(pressedLink
      ? [
          {
            label: savedUrls.has(pressedLink) ? 'Remove from Read later' : 'Save to Read later',
            icon: <BookOpen />,
            onSelect: () => changeReadLater(pressedLink, !savedUrls.has(pressedLink)),
            group: linkGroup,
          },
          { label: 'Open link', icon: <ExternalLink />, onSelect: () => window.open(pressedLink, '_blank', 'noopener,noreferrer'), group: linkGroup },
          { label: 'Copy link address', icon: <Link2 />, onSelect: () => copy(pressedLink, 'Link'), group: linkGroup },
        ]
      : []),
    ...(pressedItem
      ? [
          // Toggles that item's to-do (the toast says which way, with Undo).
          { label: 'To-do for this item', icon: <ListTodo />, onSelect: () => changeTodo(pressedItem), group: itemGroup },
          ...(onOpenThread && !m.isReply && m.thread?.botAnswers
            ? [{ label: 'Ask about this item', icon: <MessageSquare />, onSelect: () => onOpenThread(pressedItem), group: itemGroup }]
            : []),
        ]
      : []),
    ...(quote
      ? [
          { label: 'Quote selection', hint: quote.trim().slice(0, 40), icon: <Quote />, onSelect: () => askQuote(quote, quoteFrom), group: quoteGroup },
          { label: 'Copy selection', icon: <Copy />, onSelect: () => copy(quote.trim(), 'Selection'), group: quoteGroup },
        ]
      : []),
  ]
  const messageGroup = pressedActions.length ? 'Message' : undefined
  const messageActions: MenuAction[] = [
    ...(onOpenThread && !m.isReply
      ? [{ label: m.thread?.replies ? 'Open thread' : 'Reply in thread', icon: <MessageSquare />, onSelect: () => onOpenThread() }]
      : []),
    ...(!pressedItem
      ? [{ label: todo ? 'Remove from To-do' : 'Add to To-do', icon: todo ? <ListChecks /> : <ListTodo />, onSelect: () => changeTodo(null, !todo) }]
      : []),
    ...(!m.isReply
      ? [
          {
            label: reminder ? 'Change reminder' : 'Remind me…',
            hint: reminder ? whenLabel(reminder.dueAt) : undefined,
            icon: <AlarmClock />,
            onSelect: () => {},
            remind: true,
          },
        ]
      : []),
    { label: 'Save as note', icon: <FileDown />, onSelect: () => void saveNote() },
    { label: 'Copy text', icon: <Copy />, onSelect: copyText },
    // A finger's long-press opens this menu, so a post's text is selected from here (a mouse just drags).
    ...(!editable && menu && !menu.at
      ? [
          {
            label: 'Select text',
            hint: 'to quote it',
            icon: <TextSelect />,
            onSelect: selectText,
          },
        ]
      : []),
    ...(!pressedLink ? [{ label: 'Copy link to message', icon: <Link2 />, onSelect: () => copy(`${location.origin}/messages/${m.id}`, 'Link') }] : []),
    // A post that's a note: also on its own page, in the note editor (with its backlinks). A job's
    // post is read-only here; edited there, a rewrite by the job keeps my version (job-notes.server.ts).
    ...(m.noteId
      ? [
          {
            label: 'Open as note',
            icon: <NotebookText />,
            onSelect: () => openAsNote(m.noteId!),
          },
        ]
      : []),
    ...actions,
  ].map((a) => ({ ...a, group: messageGroup }))
  return { actions: [...pressedActions, ...messageActions], pressedName: linkGroup ?? itemGroup }
}
