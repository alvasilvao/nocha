import { useAuthorDm } from '#/hooks/use-assistant'
import { channelLink } from '#/lib/channel-link'
import { Link, useRouter } from '@tanstack/react-router'
import { MoreHorizontal, SmilePlus } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { AgentIcon } from '#/components/AgentIcon'
import { AgentMark } from '#/components/AgentMark'
import { DayText } from '#/components/DayText'
import { IconTile } from '#/components/IconTile'
import { MessageSheet, PointMenu } from '#/components/MessageMenu'
import type { MenuModel, MenuView } from '#/components/MessageMenu'
import { POST_EDITOR_OPEN, PostEditor } from '#/components/PostEditor'
import { quotableSelection } from '#/components/QuoteSelection'
import { LinkCard } from '#/components/messages/LinkCard'
import { MessageToolbar } from '#/components/messages/MessageToolbar'
import { placeIn } from '#/components/messages/days'
import type { Place } from '#/components/messages/days'
import { ReminderBadge } from '#/components/messages/ReminderBadge'
import { itemTitle, messageMenu } from '#/components/messages/message-actions'
import type { MessageAction, Pressed } from '#/components/messages/message-actions'
import { useMessageChanges } from '#/components/messages/use-message-changes'
import { LinkMenuModel, linkAt } from '#/components/text-link-menu'
import type { PressedLink } from '#/components/text-link-menu'
import { ThreadFooter } from '#/components/threads/ThreadFooter'
import { useItemReplyButtons } from '#/components/threads/use-item-reply-buttons'
import { Button } from '#/components/ui/button'
import type { Message } from '#/functions/messages'
import { useLongPress } from '#/hooks/use-long-press'
import { copy } from '#/lib/copy'
import { editorViews } from '#/lib/note-editor'
import { longDay, shortDate } from '#/lib/dates'
import { noteSlug } from '#/lib/note-links'
import { postDay, standingName, withoutDay } from '#/lib/post-title'
import { linkKind } from '#/lib/nocha-links'
import { QUOTE_FROM } from '#/hooks/use-open-note'
import { quoteAttr } from '#/lib/quote'
import { cn } from '#/lib/utils'
import { useParts } from '#/styles'

/** What keeps its own click inside a post: links, controls, the post's editor, media. */
const OWN_CLICK = 'a, button, input, textarea, select, label, summary, img, audio, video, [contenteditable="true"], .cm-editor, [data-selecting], ' + QUOTE_FROM

/** In a feed, a read post taller than this folds (to max-h-48: not for just a few lines more). */
const LONG_PX = 320

/**
 * One message: avatar, author, time, markdown body, my reactions, its reminder.
 * Long-press (a phone) opens the message menu as a sheet from the bottom; right-click (a mouse)
 * opens it at the pointer (MessageMenu.tsx): reactions, then what was pressed, under its name (a
 * link: the lines it has in a note, text-link-menu.tsx; an item: its To-do, a line in today's note linking back here; a
 * selection: Quote, Copy), then the message's own lines in a fixed order: Reply in thread, To-do,
 * Remind me, Copy, Open as note, then `actions` (the page's own: Mark unread, Hide).
 * On channel pages a click or a tap on it opens its thread.
 * On a wide screen a toolbar shows on hover too: react, reply, To-do, copy, ⋯.
 * What it looks like is its own (`m.look`, server/message-view.server.ts), the same on every page. A page only says
 * where it sits (`place`, from MessageDays); on its own, nothing's around it.
 */
export function MessageItem({
  m,
  actions = [],
  place = placeIn(undefined, m),
  fold = false,
  startEditing = false,
  primary = false,
  inThread = false,
  onOpenThread,
  reply,
  replyBoxed,
}: {
  m: Message
  actions?: MessageAction[]
  /** Opens this post's thread (with `item`: that item quoted). Given on channel pages. */
  onOpenThread?: (item?: string) => void
  /** Under the post, in place of its thread's footer (Catch up: threads/CardReply.tsx). */
  reply?: React.ReactNode
  /** Its reply box is on the page already (CardReplyBar): the footer doesn't offer Reply again. */
  replyBoxed?: boolean
  /** Where it is among the posts around it. `compact`: no avatar or name, the time on hover, in a style that groups posts (Parts.groupPosts). */
  place?: Place
  /** An entry that's been read: a long one shows its start, with Read more. */
  fold?: boolean
  startEditing?: boolean // a post that's a note opens in its editor, focused (e.g. today's note in the Journal)
  primary?: boolean // the channel's active post to start with (the latest of mine): it has the mic
  // The post at the head of its own thread: read there (edited in its channel), and without the
  // #m<id> anchor, which is the channel's (beside it on a wide screen).
  inThread?: boolean
}) {
  const router = useRouter()
  const ui = useParts()
  // An entry is led by its heading, with who and when under it; a day of the Journal by its day, with no avatar or
  // name. Both take the full width.
  const entry = m.look === 'entry'
  const day = m.look === 'day'
  const compact = place.compact && ui.groupPosts
  const dm = useAuthorDm(compact || day ? undefined : m.author)
  const agentLink = dm ? { ...channelLink(dm.id), 'aria-label': `DM ${dm.label}`, title: `DM ${dm.label}` } : null
  const avatar = <IconTile icon={m.authorIcon ?? '🙂'} seed={m.author === 'me' ? undefined : m.author} />
  const by = entry ? (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden className="text-sm leading-none"><AgentIcon icon={m.authorIcon ?? '🙂'} /></span>
      {m.authorName}
    </span>
  ) : m.authorName
  const author = agentLink ? <Link {...agentLink} className="hover:underline">{by}</Link> : by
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
  const folded = entry && fold && !editable && long && !readMore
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
  const changes = useMessageChanges(m)
  const { todo, changeTodo, reactions, react, reminder } = changes

  // The message menu: what was pressed (a link, an item) decides some of its lines.
  const [menu, setMenu] = useState<Pressed | null>(null)
  const [sheet, setSheet] = useState<MenuView | null>(null)
  // The link pressed stays while the menu closes; its own reminder (a note's) may be what's being set.
  const [shown, setShown] = useState<{ link: PressedLink | null; n: number }>({ link: null, n: 0 })
  const [remindLink, setRemindLink] = useState(false)
  const ref = useLongPress<HTMLElement>((link, target, at) => {
    const sel = quotableSelection()
    const quote = sel && ref.current?.contains(document.getSelection()?.anchorNode ?? null) ? sel.text : null
    // A link in its text, or a card's under it.
    const card = link && !link.closest('.md') && linkKind(link.href) ? { kind: 'link' as const, target: link.getAttribute('href')!, el: link } : null
    const pressed = { link: (target && linkAt(target)) ?? card, item: itemTitle(target), at: at.mouse ? at : null, quote }
    setMenu(pressed)
    setShown((x) => ({ link: pressed.link, n: x.n + 1 }))
    setRemindLink(false)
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
      if (![...(ref.current?.querySelectorAll('.md, .day-text') ?? [])].some((el) => el.contains(e.target as Node))) setSelecting(false)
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

  const allText = () => {
    // A note in its editor, or read in one (a day): all of it, also what's folded.
    const box = ref.current?.querySelector('.cm-editor')
    return (box && editorViews.get(box)?.state.doc.toString().trim()) || shownText()
  }
  const shownText = () => [...(ref.current?.querySelectorAll<HTMLElement>('.md') ?? [])].map((el) => el.innerText.trim()).join('\n\n')
  const copyText = () => copy(allText(), 'Text')

  const linesFor = (link: MenuModel | null) => messageMenu({
    m,
    menu,
    link,
    remindLink: () => {
      setRemindLink(true)
      setSheet('remind')
    },
    changes,
    actions,
    editable,
    quoteFrom,
    onOpenThread,
    copyText,
    selectText: () => {
      setSelecting(true)
      toast('Long-press the text to select it, then tap Quote', { icon: '❝' })
    },
    openAsNote: (id) => router.navigate({ to: '/notes/$', params: { _splat: noteSlug(id) }, search: {} }),
  })
  // On top of the sheet: what was pressed, when it's a link or an item, over whose message it is.
  const byline = `${m.authorName} · ${m.time}`
  // Read off the page only for an open menu, and kept while it closes: reading it makes the browser lay the page out.
  const firstLine = useRef<string>(undefined)
  if (menu) firstLine.current = allText().split('\n')[0]?.slice(0, 120)
  const modelFor = (link: MenuModel | null): MenuModel => {
    const { actions: lines, pressedName } = linesFor(link)
    return {
      title: pressedName ?? byline,
      subtitle: pressedName ? byline : firstLine.current,
      reactions,
      onReact: react,
      actions: lines,
      remind: m.isReply ? null : { dueAt: reminder?.dueAt ?? null, set: changes.remind },
    }
  }
  const menusFor = (link: MenuModel | null) => {
    const model = modelFor(link)
    return (
      <>
        <MessageSheet model={remindLink && link ? link : model} open={sheet !== null} view={sheet ?? 'main'} onClose={closeMenu} />
        {sheet === null && <PointMenu model={model} at={menu?.at ?? null} onClose={closeMenu} onView={setSheet} />}
      </>
    )
  }
  const openMenuAt = (v: MenuView) => {
    if (!menu) setShown((x) => ({ link: null, n: x.n }))
    setRemindLink(false)
    setMenu((mm) => mm ?? { link: null, item: null, at: null, quote: null })
    setSheet(v)
  }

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

  // A post that starts with a heading is led by it, above the byline; without the day, which is on the line over it.
  // A standing note (not named by a day) is led by its name instead, as on its own page: there too, a heading that only
  // repeats the name isn't shown (its editor leaves it out: titleLines in live-preview.ts).
  const name = entry && m.noteId ? standingName(m.noteId) : null
  // One of mine in its thread: its note, only to read, as in its channel. (A question to an agent reads as a message.)
  const asNote = !editable && !!m.noteId && m.noteBody !== null && (day || (entry && m.author === 'me' && !m.thread?.question))
  const first = entry && !editable && !asNote ? /^\s*<h([1-4])\b[^>]*>([\s\S]*?)<\/h\1>/.exec(m.html) : null
  const heading = name ? undefined : first?.[0]
  const led = heading ?? (name && first?.[2].replace(/<[^>]*>/g, '').trim().toLowerCase() === name.toLowerCase() ? first[0] : '')
  const fullDate = day && longDay(postDay(m))
  const text = (html: string) => (
    <div className="md" data-selecting={selecting ? '' : undefined} {...quoteAttr(quoteFrom)} dangerouslySetInnerHTML={{ __html: html }} />
  )
  const marks = (reminder || todo) && (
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
        (entry || day) && 'flex-col py-3',
        place.rule && 'border-t',
        'data-[pressed]:bg-muted/80 has-[[data-state=open]]:bg-muted/50',
        todo && 'bg-success/5 hover:bg-success/10',
        reminder?.due && 'bg-primary/5 hover:bg-primary/10',
        menu && 'bg-muted/60',
      )}
    >
      {!entry && !day && (
        <div className={ui.messageGutter}>
          {compact ? (
            <time className={ui.messageHoverTime}>
              {m.time}
            </time>
          ) : (
            <div className={ui.messageAvatar}>
              {agentLink ? <Link {...agentLink} tabIndex={-1} className="inline-block">{avatar}</Link> : avatar}
            </div>
          )}
        </div>
      )}
      <div className={cn('min-w-0 flex-1', editable && !place.title && 'max-md:pr-6')}>
        {/* As the entry's title, not the section label a heading is inside a post. */}
        {heading && (
          <div className="mb-0.5 [&_.md>*]:!m-0 [&_.md>*]:!text-xl [&_.md>*]:!leading-snug [&_.md>*]:!font-bold [&_.md>*]:!tracking-normal [&_.md>*]:!text-foreground [&_.md>*]:!normal-case">
            {text(withoutDay(heading, postDay(m)))}
          </div>
        )}
        {name && <h3 className="mb-0.5 text-xl leading-snug font-bold">{name}</h3>}
        {day ? (
          (place.title || marks) && (
            <div className="mb-1 flex min-h-8 items-baseline gap-2 pr-8">
              {place.title && <h3 className="text-xl leading-snug font-bold">{place.title}</h3>}
              {place.title && place.title !== fullDate && <span className={ui.messageTime}>{fullDate}</span>}
              {marks}
            </div>
          )
        ) : entry ? (
          <div className="mb-1 flex items-center gap-1.5">
            <span className={ui.messageTime}>{author} · {m.time}</span>
            {marks}
          </div>
        ) : (
          !compact && (
            <div className={ui.messageByline}>
              <span className={ui.messageAuthor}>{author}</span>
              <span className={ui.messageTime}>{m.time}</span>
              {marks}
            </div>
          )
        )}
        {/* A post that follows another of the same author has no header line: the badge goes on top. */}
        {compact && reminder && <ReminderBadge reminder={reminder} onOpen={() => openMenuAt('remind')} />}
        {editable && m.noteId && m.noteBody !== null && m.noteHash ? (
          <PostEditor noteId={m.noteId} body={m.noteBody} html={m.noteHtml} drawn={m.noteDrawn} hash={m.noteHash} at={m.noteAt} active={active} autoFocus={startEditing} />
        ) : (
          <div ref={body} className={cn(heading && 'mt-2.5', folded && 'max-h-48 overflow-hidden [mask-image:linear-gradient(black_60%,transparent)]')}>
            {asNote && m.noteId && m.noteBody !== null ? (
              <DayText noteId={m.noteId} body={m.noteBody} html={m.noteHtml} drawn={m.noteDrawn} selecting={selecting} from={quoteFrom} />
            ) : (
              text(m.html.slice(led.length))
            )}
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
        {reply ?? (onOpenThread && m.thread && <ThreadFooter m={m} t={m.thread} boxed={replyBoxed} onOpen={() => onOpenThread()} />)}
      </div>

      {/* Phone: my own posts that are notes are editors (a long-press there selects text), so they
          keep a ⋯ for the menu; on the others a long-press opens it. */}
      {editable && (
        <Button
          variant="ghost"
          size="icon"
          aria-label="More"
          className={cn('absolute right-1.5 size-7 text-muted-foreground md:hidden', day ? 'top-3' : 'top-1.5')}
          onClick={() => openMenuAt('main')}
        >
          <MoreHorizontal />
        </Button>
      )}
      {/* Phone: long-press opens the sheet. Desktop: right-click at the pointer, or the toolbar. */}
      {shown.link ? (
        <LinkMenuModel key={shown.n} pressed={shown.link} s={{ messageId: m.id }}>
          {menusFor}
        </LinkMenuModel>
      ) : (
        menusFor(null)
      )}

      <MessageToolbar
        reactions={reactions}
        onReact={react}
        onReply={onOpenThread && !m.isReply ? () => onOpenThread() : undefined}
        todo={todo}
        onTodo={() => changeTodo(null, !todo)}
        onCopy={copyText}
        actions={linesFor(null).actions}
        onView={openMenuAt}
      />
    </article>
  )
}
