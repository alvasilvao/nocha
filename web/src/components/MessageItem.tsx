import { useRouter } from '@tanstack/react-router'
import {
  AlarmClock,
  BookOpen,
  Copy,
  ExternalLink,
  FileDown,
  Link2,
  ListChecks,
  ListTodo,
  MessageSquare,
  MoreHorizontal,
  NotebookText,
  Quote,
  SmilePlus,
  TextSelect,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState, useLayoutEffect } from 'react'
import { toast } from 'sonner'
import { AgentMark } from '#/components/AgentMark'
import { IconTile } from '#/components/IconTile'
import { ThreadFooter, useItemReplyButtons } from '#/components/Thread'
import { POST_EDITOR_OPEN, PostEditor } from '#/components/PostEditor'
import { Button } from '#/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '#/components/ui/dropdown-menu'
import { MenuItems, MessageSheet, PointMenu, QUICK_REACTIONS, whenLabel } from '#/components/MessageMenu'
import type { MenuAction, MenuModel, MenuView } from '#/components/MessageMenu'
import { useLongPress } from '#/hooks/use-long-press'
import { useOpenNote } from '#/hooks/use-open-note'
import { hidePreview, setReaction, setReminder } from '#/functions/messages'
import { saveMessageNote } from '#/functions/notes'
import { setMessageTodo } from '#/functions/todos'
import { noteSlug } from '#/lib/note-links'
import type { LinkPreview, Message } from '#/functions/messages'
import { cn } from '#/lib/utils'
import { quoteAttr, shortDate } from '#/lib/quote'
import { askQuote, quotableSelection } from '#/components/QuoteSelection'
import { useParts } from '#/styles'
import { failed, savedOffline } from '#/lib/notice'
import { enqueue } from '#/lib/outbox'

type MessageAction = { label: string; onSelect: () => void; destructive?: boolean; icon?: React.ReactNode }

/** What keeps its own click inside a post: links, controls, the post's editor, media. */
const OWN_CLICK = 'a, button, input, textarea, select, label, summary, img, audio, video, [contenteditable="true"], .cm-editor, [data-selecting]'

/** In a feed, a read post taller than this folds (to max-h-48: not for just a few lines more). */
const LONG_PX = 320

/** Posts by the same author this close together read as one: no second avatar or name. */
const GROUP_MS = 5 * 60_000
export const continues = (prev: Message | undefined, m: Message) =>
  !!prev && prev.author === m.author && prev.day === m.day && m.createdAt - prev.createdAt < GROUP_MS

/** Messages in days, for a day pill (DayDivider) on top of each. */
export function byDay(messages: Message[]) {
  const days: { day: string; messages: Message[] }[] = []
  for (const m of messages) {
    if (days.at(-1)?.day !== m.day) days.push({ day: m.day, messages: [] })
    days.at(-1)!.messages.push(m)
  }
  return days
}

/**
 * One message: avatar, author, time, markdown body, my reactions, its reminder.
 * Long-press (a phone) opens the message menu as a sheet from the bottom; right-click (a mouse)
 * opens it at the pointer (MessageMenu.tsx): reactions, then what was pressed, under its name (a
 * link: Read later, Open, Copy; an item: its To-do, a line in today's note linking back here; a
 * selection: Quote, Copy), then the message's own lines in a fixed order: Reply in thread, To-do,
 * Remind me, Copy, Open as note, then `actions` (the page's own: Mark unread, Hide).
 * On channel pages a click or a tap on it opens its thread.
 * On a wide screen a toolbar shows on hover too: react, reply, To-do, copy, ⋯.
 * `compact`: it follows the same author's post (continues): no avatar or name, the time on hover,
 * in a style that groups posts (Parts.groupPosts).
 */
export function MessageItem({
  m,
  actions = [],
  compact: continued = false,
  startEditing = false,
  primary = false,
  inThread = false,
  onOpenThread,
  feed,
}: {
  m: Message
  actions?: MessageAction[]
  /** Opens this post's thread (with `item`: that item quoted). Given on channel pages. */
  onOpenThread?: (item?: string) => void
  compact?: boolean
  startEditing?: boolean // a post that's a note opens in its editor, focused (e.g. today's note in the Journal)
  primary?: boolean // the channel's active post to start with (the latest of mine): it has the mic
  // The post at the head of its own thread: read there (edited in its channel), and without the
  // #m<id> anchor, which is the channel's (beside it on a wide screen).
  inThread?: boolean
  // In a channel's feed: an entry led by its heading, with who and when under it, the full width.
  // `fold`: it's been read, so a long one shows its start, with Read more. `rule`: a line above it.
  feed?: { fold: boolean; rule: boolean }
}) {
  const router = useRouter()
  const ui = useParts()
  const compact = !feed && continued && ui.groupPosts
  // My own posts that are notes (the Journal) are edited where they are, always: the editor is the post,
  // as on a note page (PostEditor). Posts by jobs are read-only in channels.
  // Also one a job replied under (daily-review on a daily note). Not a question to an agent (in its
  // DM): it's answered as asked, so it reads as a message.
  const editable = !inThread && !!(m.noteId && m.noteBody !== null && m.noteHash && m.author === 'me' && !m.thread?.question)
  const [active, setActive] = useState(primary || startEditing)
  const body = useRef<HTMLDivElement>(null)
  const [long, setLong] = useState(false)
  const [readMore, setReadMore] = useState(false)
  // Before the page lands on a post (the channel's effect), so it lands among folded ones.
  useLayoutEffect(() => {
    setLong(!!body.current && body.current.scrollHeight > LONG_PX)
    // Opened at this post (from search, a quote's link): all of it.
    if (new RegExp(`^#m${m.id}(/|$)`).test(window.location.hash)) setReadMore(true)
  }, [m.id, m.html])
  const folded = !!feed?.fold && !editable && long && !readMore
  useEffect(() => {
    if (startEditing) setActive(true)
  }, [startEditing])
  useEffect(() => setActive((a) => a || primary), [primary])
  // Another post became active (written in): this one hands over the mic.
  useEffect(() => {
    const onActive = (e: Event) => setActive((e as CustomEvent<string>).detail === m.noteId)
    window.addEventListener(POST_EDITOR_OPEN, onActive)
    return () => window.removeEventListener(POST_EDITOR_OPEN, onActive)
  }, [m.noteId])
  // Shown at once; the server's answer (and the refresh after it) catches up.
  const [todo, setTodo] = useState(m.todo)
  const [savedUrls, setSavedUrls] = useState(() => new Set(m.savedUrls))
  useEffect(() => setTodo(m.todo), [m.todo])
  useEffect(() => setSavedUrls(new Set(m.savedUrls)), [m.savedUrls])

  const openNote = useOpenNote()
  const saveNote = async () => {
    const r = await saveMessageNote({ data: m.id }).catch((e: unknown) => ({ ok: false as const, error: e }))
    if (!r.ok) return failed(r.error, "Couldn't save it")
    router.invalidate()
    toast(`Saved in ${r.id}`, { icon: '📝', action: { label: 'Open', onClick: () => openNote(noteSlug(r.id)) } })
  }

  // item: the pressed item's title, or null for the whole message. on: undefined toggles it.
  const changeTodo = async (item: string | null, on?: boolean, undoable = true) => {
    let now: boolean
    // The whole message: its mark flips at once. (An item's can't be told before the server answers.)
    const before = todo
    if (item === null) setTodo(on ?? !todo)
    try {
      ;({ on: now } = await setMessageTodo({ data: { messageId: m.id, item, on } }))
    } catch (e) {
      setTodo(before)
      failed(e, "Couldn't update To-do")
      return
    }
    if (now) setTodo(true)
    router.invalidate()
    if (undoable)
      toast(now ? `Added to today's to-dos${item ? `: ${item}` : ''}` : 'Removed from To-do', {
        icon: '✅',
        action: { label: 'Undo', onClick: () => changeTodo(item, !now, false) },
      })
  }

  const changeReadLater = async (url: string, on: boolean, undoable = true) => {
    const mark = (saved: boolean) =>
      setSavedUrls((s) => {
        const n = new Set(s)
        if (saved) n.add(url)
        else n.delete(url)
        return n
      })
    mark(on)
    // Through the outbox (lib/outbox.ts): offline, it's kept here and sent when Nocha is back.
    let r: 'sent' | 'queued'
    try {
      r = await enqueue({ kind: 'later-save', messageId: m.id, url, on })
    } catch (e) {
      mark(!on)
      failed(e, "Couldn't update Read later")
      return
    }
    if (r === 'queued') return savedOffline(on ? 'Saved to Read later on this device' : 'Taken off Read later on this device')
    if (undoable)
      toast(on ? 'Saved to Read later' : 'Removed from Read later', {
        icon: '📖',
        action: { label: 'Undo', onClick: () => changeReadLater(url, !on, false) },
      })
  }

  // The message menu: what was pressed (a link, an item) decides some of its lines.
  // quote: text selected in it when the menu opened (a right-click on a selection), to quote.
  const [menu, setMenu] = useState<{ link: string | null; item: string | null; at: { x: number; y: number } | null; quote: string | null } | null>(null)
  const [sheet, setSheet] = useState<MenuView | null>(null)
  const ref = useLongPress<HTMLElement>((link, target, at) => {
    const href = link?.getAttribute('href') ?? null
    const sel = quotableSelection()
    const quote = sel && ref.current?.contains(document.getSelection()?.anchorNode ?? null) ? sel.text : null
    setMenu({ link: href && /^https?:/i.test(href) ? href : null, item: itemTitle(target), at: at.mouse ? at : null, quote })
    if (!at.mouse) setSheet('main')
  })
  // Where its words come from when quoted (QuoteSelection): the post (the link goes to it in its
  // channel), and its note, where the line quoted is marked.
  const quoteFrom = { msg: m.id, note: m.noteId ?? undefined, label: `${m.authorName} · ${shortDate(m.createdAt)}` }
  // "Select text" (phone): a long-press on it selects text instead of opening the menu, until a tap
  // elsewhere; the Quote button shows by what's selected.
  const [selecting, setSelecting] = useState(false)
  useEffect(() => {
    if (!selecting) return
    const off = (e: PointerEvent) => {
      if (![...(ref.current?.querySelectorAll('.md') ?? [])].some((el) => el.contains(e.target as Node))) setSelecting(false)
    }
    document.addEventListener('pointerdown', off)
    return () => document.removeEventListener('pointerdown', off)
  }, [selecting, ref])

  const closeMenu = () => {
    setSheet(null)
    setMenu(null)
  }

  // 💬 on each item of a post the bot answers about: ask about that item in its thread.
  useItemReplyButtons(ref, m.html, onOpenThread && m.thread?.botAnswers ? (item) => onOpenThread(item) : null)

  // Mark saved links in the server-rendered HTML (styles.css draws the 📖).
  useEffect(() => {
    ref.current?.querySelectorAll<HTMLAnchorElement>('.md a[href]').forEach((a) => {
      a.toggleAttribute('data-saved', savedUrls.has(a.getAttribute('href') ?? ''))
    })
  }, [ref, savedUrls, m.html])

  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      // navigator.clipboard needs a secure context; the old way works over plain http too.
      const ta = Object.assign(document.createElement('textarea'), { value: text })
      ta.style.cssText = 'position:fixed;opacity:0'
      document.body.append(ta)
      ta.select()
      const ok = document.execCommand('copy')
      ta.remove()
      if (!ok) return void toast.error("Couldn't copy")
    }
    toast(`${what} copied`, { icon: '📋' })
  }
  const allText = () => [...(ref.current?.querySelectorAll<HTMLElement>('.md') ?? [])].map((el) => el.innerText.trim()).join('\n\n')
  const copyText = () => copy(allText(), 'Text')

  // Reactions and the reminder show at once; the server's answer (and the refresh) catches up.
  const [reactions, setReactions] = useState(m.reactions)
  useEffect(() => setReactions(m.reactions), [m.reactions])
  const react = async (emoji: string) => {
    const on = !reactions.includes(emoji)
    setReactions((r) => (on ? [...r, emoji] : r.filter((e) => e !== emoji)))
    try {
      await setReaction({ data: { messageId: m.id, emoji, on } })
    } catch (e) {
      setReactions((r) => (on ? r.filter((x) => x !== emoji) : [...r, emoji]))
      failed(e, "Couldn't react")
      return
    }
    router.invalidate()
  }
  const [reminder, setReminderState] = useState(m.reminder)
  useEffect(() => setReminderState(m.reminder), [m.reminder])
  const remind = async (dueAt: number | null) => {
    const before = reminder
    setReminderState(dueAt === null ? null : { dueAt, due: false })
    try {
      await setReminder({ data: { messageId: m.id, dueAt } })
    } catch (e) {
      setReminderState(before)
      failed(e)
      return
    }
    router.invalidate()
    if (dueAt === null) toast('Reminder cancelled', { icon: '⏰' })
    else
      toast(`I'll remind you ${whenLabel(dueAt).replace(/^(Today|Tomorrow)/, (w) => w.toLowerCase())}`, {
        icon: '⏰',
        action: before ? undefined : { label: 'Undo', onClick: () => remind(null) },
      })
  }

  const domain = (url: string) => {
    try {
      return new URL(url).hostname.replace(/^www\./, '')
    } catch {
      return url
    }
  }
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
            onSelect: () => {
              setSelecting(true)
              toast('Long-press the text to select it, then tap Quote', { icon: '❝' })
            },
          },
        ]
      : []),
    ...(!pressedLink ? [{ label: 'Copy link to message', icon: <Link2 />, onSelect: () => copy(`${location.origin}/m/${m.id}`, 'Link') }] : []),
    // A post that's a note: also on its own page, in the note editor (with its backlinks). A job's
    // post is read-only here; edited there, a rewrite by the job keeps my version (job-notes.server.ts).
    ...(m.noteId
      ? [
          {
            label: 'Open as note',
            icon: <NotebookText />,
            onSelect: () => router.navigate({ to: '/notes/$', params: { _splat: noteSlug(m.noteId!) }, search: {} }),
          },
        ]
      : []),
    ...actions,
  ].map((a) => ({ ...a, group: messageGroup }))
  const menuActions = [...pressedActions, ...messageActions]
  // On top of the sheet: what was pressed, when it's a link or an item, over whose message it is.
  const pressedName = linkGroup ?? itemGroup
  const byline = `${m.authorName} · ${m.time}`
  const model: MenuModel = {
    title: pressedName ?? byline,
    subtitle: pressedName ? byline : allText().split('\n')[0]?.slice(0, 120),
    reactions,
    onReact: react,
    actions: menuActions,
    remind: m.isReply ? null : { dueAt: reminder?.dueAt ?? null, set: remind },
  }
  const openMenuAt = (v: MenuView) => {
    setMenu((mm) => mm ?? { link: null, item: null, at: null, quote: null })
    setSheet(v)
  }

  const tool = ui.messageTool

  // A click or a tap on a post opens its thread (channel pages), unless it's on something that does
  // its own thing, or it's about selecting text. A long-press's click never gets here (useLongPress).
  const hadSelection = useRef(false)
  const openOnClick = (e: React.MouseEvent) => {
    if (!onOpenThread || m.isReply || menu || sheet !== null) return
    const target = e.target as Element
    // Menus and sheets are portals: their clicks bubble here in React, though not in the page.
    if (!ref.current?.contains(target) || target.closest(OWN_CLICK)) return
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    // Dragging over text, or a tap that only clears a selection, isn't a click on the post.
    if (hadSelection.current || document.getSelection()?.isCollapsed === false) return
    onOpenThread()
  }

  // A post that starts with a heading is led by it, above the byline.
  const heading = feed && !editable ? /^\s*<h([1-4])\b[^>]*>[\s\S]*?<\/h\1>/.exec(m.html)?.[0] : undefined
  const text = (html: string) => (
    <div className="md" data-selecting={selecting ? '' : undefined} {...quoteAttr(quoteFrom)} dangerouslySetInnerHTML={{ __html: html }} />
  )
  const marks = (
    <>
      {reminder && <ReminderBadge reminder={reminder} onOpen={() => openMenuAt('remind')} />}
      {todo && (
        <span className="text-xs" title="On your To-do list" aria-label="On your To-do list">
          ✅
        </span>
      )}
    </>
  )

  return (
    <article
      ref={ref}
      id={inThread ? undefined : `m${m.id}`}
      onPointerDown={() => (hadSelection.current = document.getSelection()?.isCollapsed === false)}
      onClick={openOnClick}
      className={cn(
        'message group relative flex scroll-mt-[calc(var(--pane-header)+0.5rem)]',
        ui.message,
        compact ? ui.messageCompact : ui.messageFull,
        feed && 'flex-col py-3',
        feed?.rule && 'border-t',
        'data-[pressed]:bg-muted/80 has-[[data-state=open]]:bg-muted/50',
        todo && 'bg-success/5 hover:bg-success/10',
        reminder?.due && 'bg-primary/5 hover:bg-primary/10',
        menu && 'bg-muted/60',
      )}
    >
      {!feed && (
        <div className={ui.messageGutter}>
          {compact ? (
            <time className={ui.messageHoverTime}>
              {m.time}
            </time>
          ) : (
            <div className={ui.messageAvatar}>
              <IconTile icon={m.authorIcon ?? '🙂'} seed={m.author === 'me' ? undefined : m.author} />
            </div>
          )}
        </div>
      )}
      <div className={cn('min-w-0 flex-1', editable && 'max-md:pr-6')}>
        {/* As the entry's title, not the section label a heading is inside a post. */}
        {heading && (
          <div className="mb-0.5 [&_.md>*]:!m-0 [&_.md>*]:!text-lg [&_.md>*]:!leading-snug [&_.md>*]:!font-bold [&_.md>*]:!tracking-normal [&_.md>*]:!text-foreground [&_.md>*]:!normal-case">
            {text(heading)}
          </div>
        )}
        {feed ? (
          <div className="mb-1 flex items-center gap-1.5">
            <span aria-hidden className="text-sm leading-none">{m.authorIcon ?? '🙂'}</span>
            <span className={ui.messageTime}>{m.authorName} · {m.time}</span>
            {marks}
          </div>
        ) : (
          !compact && (
            <div className={ui.messageByline}>
              <span className={ui.messageAuthor}>{m.authorName}</span>
              <span className={ui.messageTime}>{m.time}</span>
              {marks}
            </div>
          )
        )}
        {/* A post that follows another of the same author has no header line: the badge goes on top. */}
        {compact && reminder && <ReminderBadge reminder={reminder} onOpen={() => openMenuAt('remind')} />}
        {editable && m.noteId && m.noteBody !== null && m.noteHash ? (
          <PostEditor noteId={m.noteId} body={m.noteBody} hash={m.noteHash} at={m.noteAt} active={active} autoFocus={startEditing} />
        ) : (
          <div ref={body} className={cn(folded && 'max-h-48 overflow-hidden [mask-image:linear-gradient(black_60%,transparent)]')}>
            {text(heading ? m.html.slice(heading.length) : m.html)}
          </div>
        )}
        {folded && (
          <button type="button" onClick={() => setReadMore(true)} className="mt-1 block text-sm font-semibold text-primary hover:underline">
            Read more
          </button>
        )}
        {m.previews.length > 0 && (
          <div className="mt-1.5 flex flex-col gap-1.5">
            {m.previews.map((p) => (
              <LinkCard key={p.url} p={p} messageId={m.id} />
            ))}
          </div>
        )}
        {(reactions.length > 0 || m.agentMark) && (
          <div className="mt-1 flex flex-wrap items-center gap-1">
            {m.agentMark && <AgentMark messageId={m.id} mark={m.agentMark} />}
            {reactions.map((e) => (
              <button
                key={e}
                type="button"
                onClick={() => react(e)}
                title="Remove reaction"
                aria-label={`Remove reaction ${e}`}
                className={ui.reaction}
              >
                {e}
              </button>
            ))}
            {reactions.length > 0 && (
              <button
                type="button"
                onClick={() => openMenuAt('emoji')}
                aria-label="Add reaction"
                className={ui.reactionAdd}
              >
                <SmilePlus className="size-4" />
              </button>
            )}
          </div>
        )}
        {onOpenThread && m.thread && <ThreadFooter m={m} t={m.thread} onOpen={() => onOpenThread()} />}
      </div>

      {/* Phone: my own posts that are notes are editors (a long-press there selects text), so they
          keep a ⋯ for the menu; on the others a long-press opens it. */}
      {editable && (
        <Button
          variant="ghost"
          size="icon"
          aria-label="More"
          className="absolute top-1.5 right-1.5 size-7 text-muted-foreground md:hidden"
          onClick={() => openMenuAt('main')}
        >
          <MoreHorizontal />
        </Button>
      )}
      {/* Phone: long-press opens the sheet. Desktop: right-click at the pointer, or the toolbar. */}
      <MessageSheet model={model} open={sheet !== null} view={sheet ?? 'main'} onClose={closeMenu} />
      {sheet === null && <PointMenu model={model} at={menu?.at ?? null} onClose={closeMenu} onView={setSheet} />}

      {/* Wide: the hover toolbar (over the message's top-right corner). */}
      <div className={ui.messageToolbar}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className={tool} title="React" aria-label="React">
              <SmilePlus />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="flex min-w-0 items-center gap-0.5 p-1">
            {QUICK_REACTIONS.map((e) => (
              <DropdownMenuItem
                key={e}
                onSelect={() => react(e)}
                aria-label={`React ${e}`}
                className={cn('size-8 justify-center p-0 text-lg', reactions.includes(e) && 'bg-primary/15')}
              >
                {e}
              </DropdownMenuItem>
            ))}
            <DropdownMenuItem onSelect={() => openMenuAt('emoji')} aria-label="More reactions" className="size-8 justify-center p-0">
              <MoreHorizontal />
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        {onOpenThread && !m.isReply && (
          <Button variant="ghost" size="icon" className={tool} title="Reply in thread" aria-label="Reply in thread" onClick={() => onOpenThread()}>
            <MessageSquare />
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon"
          className={cn(tool, todo && 'text-success hover:text-success')}
          title={todo ? 'Remove from To-do' : 'Add to To-do'}
          aria-label={todo ? 'Remove from To-do' : 'Add to To-do'}
          onClick={() => changeTodo(null, !todo)}
        >
          {todo ? <ListChecks /> : <ListTodo />}
        </Button>
        <Button variant="ghost" size="icon" className={tool} title="Copy text" aria-label="Copy text" onClick={copyText}>
          <Copy />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className={tool} title="More" aria-label="More">
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <MenuItems actions={menuActions} onSelect={(a) => (a.remind ? openMenuAt('remind') : a.onSelect())} />
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </article>
  )
}

/** ⏰ next to the time: when it comes back, or "Reminder" once it has. Opens the reminder choices. */
function ReminderBadge({ reminder, onOpen }: { reminder: NonNullable<Message['reminder']>; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        'inline-flex items-center gap-1 self-center rounded-md text-xs',
        reminder.due ? 'font-semibold text-primary' : 'text-muted-foreground hover:text-foreground',
      )}
      title={reminder.due ? 'You asked to be reminded of this' : 'Change the reminder'}
    >
      <AlarmClock className="size-3.5" />
      {reminder.due ? 'Reminder' : whenLabel(reminder.dueAt)}
    </button>
  )
}

/**
 * The item a pressed element belongs to: the text of the `###` heading it is under (or is),
 * without its "3 · " number. Null outside an item (the title, a `##` section's intro).
 */
function itemTitle(target: Element | null) {
  const md = target?.closest('.md')
  if (!target || !md) return null
  // The pressed element's top-level block in the message, then back up to its heading.
  let block: Element | null = target
  while (block && block.parentElement !== md) block = block.parentElement
  for (let b = block; b; b = b.previousElementSibling) {
    // (Without the 💬 that Thread.tsx adds to items of posts that take replies.)
    if (b.tagName === 'H3') return b.textContent?.replace(/💬\s*$/, '').replace(/^\s*\d+\s*·\s*/, '').trim() || null
    if (b.tagName === 'H1' || b.tagName === 'H2') return null
  }
  return null
}

/**
 * A link's preview (server/link-previews.server.ts): its site, title, a line about it and its
 * picture. The picture loads from that site, without a Referer, as images in
 * posts do; one that fails to load just goes. Its ✕ takes the card off this post (Undo in a toast).
 */
function LinkCard({ p, messageId }: { p: LinkPreview; messageId: number }) {
  const router = useRouter()
  const [broken, setBroken] = useState(false)
  const [hidden, setHidden] = useState(false)
  const hide = async (on: boolean) => {
    setHidden(on)
    try {
      await hidePreview({ data: { messageId, url: p.url, hidden: on } })
      if (on) toast('Preview removed', { action: { label: 'Undo', onClick: () => void hide(false) } })
      await router.invalidate()
    } catch (e) {
      setHidden(!on)
      failed(e)
    }
  }
  if (hidden) return null
  return (
    <div className="flex max-w-xl items-start gap-1">
      <a
        href={p.url}
        target="_blank"
        rel="noopener noreferrer"
        className="flex min-w-0 flex-1 gap-3 rounded-r-md border-l-4 border-border py-0.5 pl-3 no-underline hover:border-muted-foreground/50"
      >
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-xs font-medium text-muted-foreground">{p.site}</span>
          <span className="line-clamp-2 text-sm leading-snug font-semibold text-primary">{p.title}</span>
          {p.description && <span className="line-clamp-2 text-sm leading-snug text-muted-foreground">{p.description}</span>}
        </span>
        {p.image && !broken && (
          <img
            src={p.image}
            alt=""
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setBroken(true)}
            className="h-16 w-auto max-w-[40%] min-w-16 shrink-0 self-center rounded-md border object-cover md:h-20 md:min-w-20"
          />
        )}
      </a>
      <button
        type="button"
        onClick={() => void hide(true)}
        title="Remove preview"
        aria-label={`Remove preview of ${p.title}`}
        className="shrink-0 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <X className="size-4" />
      </button>
    </div>
  )
}
