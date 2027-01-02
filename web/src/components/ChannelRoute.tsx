import { useHydrated, useLoaderData, useLocation, useRouter } from '@tanstack/react-router'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, BellOff, EyeOff, MailOpen, Pin } from 'lucide-react'
import { toast } from 'sonner'
import { ChannelIcon } from '#/components/ChannelIcon'
import { JournalMark } from '#/components/JournalMark'
import { AgentIcon } from '#/components/AgentIcon'
import { setMessageHidden } from '#/functions/messages'
import { openToday } from '#/functions/notes'
import { clearNotifications } from '#/lib/push'
import { Button } from '#/components/ui/button'
import type { ChannelPage } from '#/functions/channels'
import type { Message } from '#/functions/messages'
import { MessageItem } from '#/components/MessageItem'
import { MessageDays } from '#/components/messages/MessageDays'
import { placeIn } from '#/components/messages/days'
import { Empty, HeaderDay, NewDivider, PaneHeader } from '#/components/PaneHeader'
import { ThreadView } from '#/components/Thread'
import { ChannelReplyBar } from '#/components/threads/CardReply'
import { NewThread } from '#/components/threads/NewThread'
import { useOpenThread } from '#/components/threads/open-thread'
import { FirstLine } from '#/components/FirstLine'
import { GettingStartedEnd } from '#/components/GettingStarted'
import { WantEnd } from '#/components/LookAround'
import { AgentIntro } from '#/components/AgentIntro'
import { AskBox, suggestQuestion } from '#/components/AskBox'
import { ChannelAboutButton } from '#/components/ChannelAbout'
import type { getThread } from '#/functions/threads'
import { PaneTopLine } from '#/components/PaneTop'
import { NotHere } from '#/components/PageNotice'
import { useNoteOpened } from '#/hooks/use-note-opened'
import { useEscCloses } from '#/hooks/use-esc-closes'
import { useSwipeToClose } from '#/hooks/use-swipe-to-close'
import { reset } from '#/lib/swipe'
import { channelAt, channelLink, hasThreadAt, NEW_THREAD } from '#/lib/channel-link'
import { closeOverlay } from '#/lib/overlay'
import { channelLanded } from '#/lib/page-top'
import { goBack, leavingBy } from '#/lib/page-transition'
import { useTabAgain } from '#/lib/tab-again'
import { cn } from '#/lib/utils'
import { useParts } from '#/styles'
import { agentOfDm } from '#/lib/dm'
import { dayOfDaily } from '#/lib/daily-name'
import { ymd } from '#/lib/dates'
import { DAY_START_PX, dayRead } from '#/lib/day-read'
import { flashLine, lineIn } from '#/lib/post-line'
import { failed, savedOffline } from '#/lib/notice'
import { enqueue } from '#/lib/outbox'

/** A channel's page, or a DM's, with the thread `threadId` open over it if there's one. */
export function ChannelRoute({ thread, threadId, ...data }: ChannelPage & { thread: Awaited<ReturnType<typeof getThread>>; threadId?: string }) {
  // The page the thread was opened from (history state, not the address: a copied link has none).
  // Not until hydrated: the server never has it, and a reload keeps it.
  const hydrated = useHydrated()
  const opener = useLocation({ select: (l) => l.state.from })
  const from = hydrated ? opener : undefined
  // The message the channel was opened at. It stays with a thread open since, whose address has none (or a reply's),
  // and as another page loads: the channel isn't drawn anew for those.
  const hash = useLocation({ select: (l) => (channelAt(l.pathname) === data.channel.name && !hasThreadAt(l.pathname) ? l.hash : null) })
  const [landed, setLanded] = useState(hash ?? '')
  if (hash !== null && hash !== landed) setLanded(hash)
  // Opened at a post (from the notes tree, search…): that's its note opened. A thread says so itself (Thread.tsx).
  const at = useLocation({ select: (l) => Number((l.search as { at?: unknown }).at) || undefined })
  useNoteOpened(thread ? undefined : at)
  const router = useRouter()
  const back =
    from === 'drafts'
        ? { label: 'Drafts', go: (by: 'arrow' | 'swipe') => goBack(router, by) }
        : from === 'catch-up'
          ? { label: 'Catch up', go: (by: 'arrow' | 'swipe') => goBack(router, by) }
          : from === 'todo'
            ? { label: 'To-do', go: (by: 'arrow' | 'swipe') => goBack(router, by) }
            : undefined
  // Closing the thread (lib/overlay.ts): back to the channel as it was, or else the channel at its post.
  // by: the ‹ arrow (the channel slides back in), or a swipe, which has already moved the page.
  const close = (by: 'arrow' | 'swipe' = 'arrow') => {
    leavingBy(by)
    closeOverlay(
      router,
      router.buildLocation({
        ...channelLink(data.channel.name),
        search: thread ? { at: thread.post.id } : {},
        hash: thread ? `m${thread.post.id}` : undefined,
      }).href,
    )
  }
  const open = !!threadId
  const dm = threadId === NEW_THREAD ? data.channel.dm : null // a new thread in it, nothing asked yet
  const openThread = useOpenThread(data.channel.name)
  // Phone: a swipe right closes the thread, the channel showing under it, at the post (or back
  // to the page it was opened from).
  const threadBox = useRef<HTMLDivElement>(null)
  const channelBox = useRef<HTMLDivElement>(null)
  useEscCloses({ box: threadBox, close })
  useSwipeToClose(threadBox, () => (back ? back.go('swipe') : close('swipe')), {
    under: () => (back ? null : channelBox.current),
    reveal: (under) => {
      const post = thread && under.querySelector<HTMLElement>(`#m${thread.post.id}`)
      if (post) under.scrollTop = post.getBoundingClientRect().top - under.getBoundingClientRect().top - under.clientHeight / 3
    },
    key: dm ? NEW_THREAD : thread?.post.id,
  })
  useLayoutEffect(() => reset(channelBox.current), [open])
  // Remount per channel (and per message jumped to) so the "New" divider and the scroll
  // position are worked out fresh. A thread opening or closing keeps the channel as it is.
  return (
    // Wide: the thread is a column of its own, its header level with the channel's (components/PaneTop.tsx).
    <div
      className={cn(
        open &&
          'relative lg:grid lg:h-full lg:grid-cols-[minmax(0,1fr)_minmax(360px,42%)] lg:grid-rows-[minmax(0,1fr)]',
      )}
    >
      <div ref={channelBox} className={cn(open && 'max-lg:hidden split-scroll lg:h-full lg:overflow-y-auto')}>
        <ChannelView key={`${data.channel.id}#${landed}`} {...data} threadOpen={open} />
      </div>
      {open && <PaneTopLine top="var(--pane-header)" />}
      {open &&
        (dm ? (
          <div ref={threadBox} data-swipe-close className="split-scroll lg:col-start-2 lg:h-full lg:overflow-y-auto lg:border-l">
            <NewThread channel={data.channel.id} who={dm} onClose={() => close()} onAsked={(id) => openThread(id)} back={back} />
          </div>
        ) : thread ? (
          <div ref={threadBox} data-swipe-close className="split-scroll lg:col-start-2 lg:h-full lg:overflow-y-auto lg:border-l">
            <ThreadView key={thread.post.id} data={thread} onClose={() => close()} back={back} />
          </div>
        ) : (
          <NotHere what="thread" onClose={() => close()} />
        ))}
    </div>
  )
}

/**
 * Where the channel opens, in the page as the server sends it: run before it's first drawn, not a second later, once the app
 * has started (ChannelView's own landing, which stays there). The same places: the message in the address, else what's marked
 * data-land, with a feed's space under its last post. And the day it opens on, in the header (HeaderDay).
 */
const LAND = `(() => {
  const list = document.currentScript.parentElement
  const land = list.querySelector('[data-land]')
  const id = /^#(m\\d+)/.exec(location.hash)?.[1] ?? (/^\\d+$/.exec(new URLSearchParams(location.search).get('at') ?? '') || [])[0]
  const post = id && document.getElementById(/^m/.test(id) ? id : 'm' + id)
  const space = list.querySelector('[data-land-space]')
  if (space && land) {
    let box = list
    while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement
    const under = space.getBoundingClientRect().top - land.getBoundingClientRect().top
    space.style.height = Math.max(0, (box ? box.clientHeight : innerHeight) - parseFloat(getComputedStyle(land).scrollMarginTop) - under) + 'px'
  }
  delete document.documentElement.dataset.landing
  history.scrollRestoration = 'manual'
  if (post) post.scrollIntoView({ block: 'start' })
  else land?.scrollIntoView({ block: land.dataset.land })
  const day = list.parentElement.querySelector('[data-header-day]')
  if (day) day.textContent = (${dayRead})(day.closest('header'), ${DAY_START_PX})
})()`

/** A long channel is drawn while it's still coming in: not its first posts, on the way to where it opens (styles.css). */
const LANDING = `document.documentElement.dataset.landing = ''`

export const NoChannel = () => <NotHere what="channel" />

type ChannelData = ChannelPage & { threadOpen: boolean }

function ChannelView({ channel, messages, pinned, lastReadId, intro, reply, nextRun, threadOpen }: ChannelData) {
  const ui = useParts()
  const router = useRouter()
  // Only behind a thread opened from Catch up: not read by that, its card there says when it is. In effects
  // only (the history's state isn't on the server).
  const onlyBehind = () => threadOpen && router.history.location.state.from === 'catch-up'
  // Where the "New" line goes: fixed for this visit, even after the cursor moves.
  const [newAfter, setNewAfter] = useState(lastReadId)
  const firstNew = messages.find((m) => m.id > newAfter)
  const anchor = useRef<HTMLDivElement>(null)
  // The newest by id: in day order (a note made ahead), it needn't be the last shown.
  const lastId = Math.max(0, ...messages.map((m) => m.id), ...pinned.map((m) => m.id))

  // Where the timeline is now: its end, or in the Journal the end of today, the days ahead (notes made
  // for a later day, e.g. by a to-do's 📅) below it. Arriving lands here; they're a scroll down.
  const now = useRef<HTMLDivElement>(null)
  const openThread = useOpenThread(channel.name)
  // The Journal's tab, tapped while it's on screen: back to today, at once as JumpToNow does.
  useTabAgain('/channels/journal', () => channel.id === 'daily' && now.current?.scrollIntoView({ block: 'end' }))

  // the Journal: my daily notes. Today's is made when I start writing it (the button, or arriving at
  // #today from the quick switcher), then opens in its editor here.
  const [suggested, setSuggested] = useState(0) // the ask box starts again with what was picked
  const isDaily = channel.id === 'daily'
  // The DM with the default agent (lib/dm.ts): questions, each answered in its thread (AskBox).
  const isAgent = channel.dm !== null
  // A channel reads as a feed; a DM is a chat, and the Journal is mine to write.
  const isFeed = !isAgent && !isDaily
  const [about, setAbout] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)
  const dailyFolder = useLoaderData({ from: '__root__', select: (d) => d.dailyFolder ?? 'Daily' }) // ?? an offline copy from before [folders]
  const today = ymd(new Date())
  const hasToday = isDaily && messages.some((m) => m.noteId && dayOfDaily(m.noteId, dailyFolder) === today)
  const tomorrow = new Date().setHours(24, 0, 0, 0)
  const ahead = isDaily ? messages.filter((m) => m.createdAt >= tomorrow) : []
  const upToNow = ahead.length ? messages.filter((m) => m.createdAt < tomorrow) : messages
  // My latest post that's a note starts as the active one (it has the mic), as a note page's does.
  const latestMine = [...upToNow].reverse().find((m) => m.author === 'me' && m.noteId && !m.thread?.botAnswers)?.id
  const writeToday = async () => {
    try {
      const { id } = await openToday()
      await router.invalidate()
      setEditId(id)
      setTimeout(() => now.current?.scrollIntoView({ block: 'end' }), 50)
    } catch (e) {
      failed(e, "Couldn't open today's note")
    }
  }
  // A feed opens with a post at the top of the screen: the first new one, else the latest, with
  // space under it when it's short. Picked on arrival (a post coming in later moves nothing), and
  // spaced before the effect below lands there.
  const space = useRef<HTMLDivElement>(null)
  const [topId] = useState(() => (isFeed ? (firstNew ?? messages.at(-1))?.id : undefined))
  useLayoutEffect(() => {
    const el = space.current
    const top = anchor.current
    const list = el?.parentElement
    if (!topId || !el || !top || !list) return
    const fill = () => {
      let box: HTMLElement | null = list
      while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement
      const screen = box ? box.clientHeight : window.innerHeight
      const under = el.getBoundingClientRect().top - top.getBoundingClientRect().top
      el.style.height = `${Math.max(0, screen - parseFloat(getComputedStyle(top).scrollMarginTop) - under)}px`
    }
    fill()
    const watch = new ResizeObserver(fill)
    watch.observe(list)
    window.addEventListener('resize', fill)
    return () => {
      watch.disconnect()
      window.removeEventListener('resize', fill)
    }
  }, [topId])
  // Seen here: this channel's notifications go from this device (their tag is the channel).
  useEffect(() => {
    if (!onlyBehind()) void clearNotifications(channel.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onlyBehind changes with threadOpen
  }, [channel.id, lastId, threadOpen])
  useEffect(() => {
    if (isDaily && window.location.hash === '#today') writeToday()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on arrival
  }, [])

  // Land on the first unread message, or at the bottom (#daily: today) when everything is read. The router's
  // scroll restoration resets the window on 'onRendered', which fires after this effect, so
  // scroll again once it has run.
  // Opened at a message (?at=<id>#m<id>: search, To-do, a notification): land on it instead, briefly
  // highlighted. At a line in it (#m<id>/<line>, a quote's link back: /messages/48?b=^k3f9a): on that line,
  // in the middle of the screen, highlighted. Before the page is drawn: in an effect after it, the router's reset showed
  // the top for a moment.
  useLayoutEffect(() => {
    // (?at=<id> without the hash, e.g. typed by hand, lands there too.)
    const hash = /^#m(\d+)(?:\/(.+))?$/.exec(safeDecode(window.location.hash))
    const id = hash?.[1] ?? /^\d+$/.exec(new URLSearchParams(window.location.search).get('at') ?? '')?.[0]
    const target = id ? document.getElementById(`m${id}`) : null
    const line = target && hash?.[2] ? lineIn(target, hash[2]) : null
    if (line) {
      flashLine(line)
    } else if (target) {
      target.setAttribute('data-pressed', '')
      setTimeout(() => target.removeAttribute('data-pressed'), 1200)
    }
    const go = () =>
      line
        ? line.scrollIntoView({ block: 'center' })
        : target
        ? target.scrollIntoView({ block: 'start' })
        : topId || (firstNew && !ahead.includes(firstNew))
          ? anchor.current?.scrollIntoView({ block: 'start' })
          : now.current?.scrollIntoView({ block: 'end' })
    go()
    channelLanded()
    const unsub = router.subscribe('onRendered', () => {
      go()
      unsub()
    })
    // Posts above can grow after this (their editors mount, pictures load) and push the place
    // landed on down: with nothing below it the page's end hid that, but a message or the Journal's
    // today has more under it. Stay on it while the page settles, until I scroll myself.
    const list = now.current?.parentElement
    const settle = list ? new ResizeObserver(() => go()) : null
    if (list) settle!.observe(list)
    const stop = () => {
      unsub()
      settle?.disconnect()
      for (const e of ['wheel', 'touchstart', 'keydown', 'pointerdown']) window.removeEventListener(e, stop, true)
    }
    for (const e of ['wheel', 'touchstart', 'keydown', 'pointerdown']) window.addEventListener(e, stop, true)
    const timer = setTimeout(stop, 2500)
    return () => {
      stop()
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on arrival
  }, [])

  // Viewing the channel marks it read: on arrival, and as new messages come in. Only messages this
  // view hasn't marked yet, so "Mark unread" on the open channel (from the sidebar) isn't undone
  // by the reload that follows it.
  // Due reminders shown here are done too (shown as reminders on this visit, not the next): here, not
  // in the loader, which also runs for a preload of an unread channel in the sidebar.
  const marked = useRef({ channel: '', upTo: 0 })
  const dueShown = [...pinned, ...messages].filter((m) => m.reminder?.due).map((m) => m.id)
  const dueKey = dueShown.join(',')
  useEffect(() => {
    if (onlyBehind()) return
    const upTo = marked.current.channel === channel.id ? marked.current.upTo : 0
    if ((lastId > lastReadId && lastId > upTo) || dueShown.length) {
      marked.current = { channel: channel.id, upTo: Math.max(lastId, upTo) }
      // Through the outbox (lib/outbox.ts): read here offline, it's read on Nocha once it's back.
      void enqueue({ kind: 'read-cursor', channelId: channel.id, lastReadId: lastId, reminders: dueShown.length ? dueShown : undefined }).catch(() => {})
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dueKey stands for dueShown; onlyBehind changes with threadOpen
  }, [channel.id, lastId, lastReadId, dueKey, router, threadOpen])

  const markUnreadFrom = async (m: Message) => {
    // My question in a DM is never unread itself: its answers are, in its thread.
    if (isAgent && m.author === 'me') {
      try {
        if ((await enqueue({ kind: 'thread-read', postId: m.id, read: false, from: m.id })) === 'queued')
          savedOffline('Marked unread on this device')
      } catch (e) {
        return failed(e, "Couldn't mark it unread")
      }
      await router.invalidate()
      return
    }
    // What's here now counts as seen by this view, so staying on it doesn't mark it read again.
    marked.current = { channel: channel.id, upTo: Math.max(lastId, marked.current.upTo) }
    try {
      if ((await enqueue({ kind: 'read-cursor', channelId: channel.id, lastReadId: m.id - 1, back: true })) === 'queued')
        savedOffline('Marked unread on this device')
    } catch (e) {
      return failed(e, "Couldn't mark it unread")
    }
    setNewAfter(m.id - 1)
    // Stay here: the channel is just unread again (the sidebar and the "New" line show it).
    await router.invalidate()
  }

  const hide = async (m: Message, hidden = true, undoable = true) => {
    try {
      await setMessageHidden({ data: { messageId: m.id, hidden } })
    } catch (e) {
      failed(e, "Couldn't update the message")
      return
    }
    router.invalidate()
    if (undoable && hidden) toast('Message hidden', { icon: '🙈', action: { label: 'Undo', onClick: () => hide(m, false, false) } })
  }

  // The post it lands on (its end otherwise), for the page the server sends too.
  const landId = topId ?? (firstNew && !ahead.includes(firstNew) ? firstNew.id : undefined)
  const hydrated = useHydrated()

  // The post with the reply box under it. Not with a thread open: it has its own box, maybe for the same post.
  const barId = isFeed && !threadOpen ? messages.at(-1)?.id : undefined

  const days = (list: Message[]) => (
    <MessageDays messages={list} breakAt={firstNew?.id} track className={cn(isDaily && 'not-first:mt-5 not-first:border-t not-first:pt-2')}>
      {(m, place) => (
        <>
          <div ref={m.id === (topId ?? firstNew?.id) ? anchor : undefined} data-land={m.id === landId ? 'start' : undefined} className="scroll-mt-[calc(var(--pane-header)+3rem)]" />
          {m.id === firstNew?.id && <NewDivider />}
          <MessageItem
            m={m}
            place={place}
            startEditing={!!editId && m.noteId === editId}
            primary={m.id === latestMine}
            // Read ones fold, but not the latest: it's what the channel was opened for.
            fold={m.id <= newAfter && m.id !== lastId}
            replyBoxed={m.id === barId}
            onOpenThread={(item) => openThread(m.id, item)}
            actions={[
              // Not on a question with no answer yet: nothing in it can be unread.
              ...(isAgent && m.author === 'me' && !m.thread?.replies
                ? []
                : [{ label: 'Mark unread from here', icon: <MailOpen />, onSelect: () => markUnreadFrom(m) }]),
              { label: 'Hide message', icon: <EyeOff />, onSelect: () => hide(m), destructive: true },
            ]}
          />
        </>
      )}
    </MessageDays>
  )

  const name = channel.dm?.label ?? (isDaily ? 'Journal' : `~${channel.name}`)
  return (
    // A DM fills the screen (on a computer the pane, the size container in __root.tsx), so its ask
    // box is at the bottom even with little in it.
    <div className={cn(isAgent && 'flex min-h-[var(--chat-height,100dvh)] flex-col md:min-h-[100cqh]')}>
      <PaneHeader
        title={
          <>
          {/* Opens About, as the ⓘ does: a DM's card on top scrolls away, its name never does. */}
          <button
            type="button"
            aria-haspopup="dialog"
            title={`About ${name}`}
            onClick={() => setAbout(true)}
            className="flex h-11 min-w-0 shrink-0 items-center gap-1 max-w-full hover:opacity-70 focus-visible:underline"
          >
            {channel.dm ? (
              <span className="shrink-0 text-[1.05rem] leading-none" aria-hidden>
                <AgentIcon icon={channel.dm.icon} />
              </span>
            ) : isDaily ? (
              <JournalMark className="size-[1.1rem] shrink-0" strokeWidth={2.5} />
            ) : (
              <ChannelIcon className="size-[1.1rem] shrink-0" strokeWidth={2.5} />
            )}
            <span className="truncate">{channel.dm?.label ?? (isDaily ? 'Journal' : channel.name)}</span>
            {channel.silent && (
              <BellOff aria-label="No notifications" className="ml-1 size-3.5 shrink-0 text-muted-foreground" strokeWidth={2.25} />
            )}
          </button>
          <HeaderDay />
          </>
        }
      >
        <ChannelAboutButton
          channelId={channel.id}
          name={name}
          icon={channel.dm?.icon ?? channel.icon}
          nextRun={nextRun}
          open={about}
          onOpenChange={setAbout}
        />
      </PaneHeader>
      {/* Standing notes in the channel's folder (not named by a date): on top, out of the timeline. */}
      {pinned.length > 0 && (
        <section aria-label="Pinned" className="border-b pb-1">
          <div className={ui.postColumn}>
            <h3 className="flex items-center gap-1.5 px-4 pt-3 text-xs font-semibold text-muted-foreground md:px-5">
              <Pin className="size-3" /> Pinned
            </h3>
            {pinned.map((m, i) => (
              <MessageItem
                key={m.id}
                m={m}
                place={placeIn(pinned[i - 1], m)}
                onOpenThread={(item) => openThread(m.id, item)}
                actions={[{ label: 'Hide message', icon: <EyeOff />, onSelect: () => hide(m), destructive: true }]}
              />
            ))}
          </div>
        </section>
      )}
      {messages.length === 0 && pinned.length === 0 && !channel.dm && (
        <Empty>{isDaily ? 'Your Journal: a note for each day. Write whatever comes up, rough is fine.' : 'No messages yet.'}</Empty>
      )}
      {!hydrated && <script nonce={router.options.ssr?.nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: LANDING }} />}
      <div data-landing-list="" className={cn('pb-4', ui.postColumn, isAgent && 'flex-1')}>
        {/* In the list (not above it): when it fills in, the view stays where it landed. */}
        {channel.dm && <AgentIntro id={agentOfDm(channel.id)!} who={channel.dm} loaded={intro} empty={messages.length === 0} onSuggest={(q) => (suggestQuestion(channel.id, q), setSuggested((n) => n + 1))} />}
        {/* A box per day, so its pill sticks under the header only while that day scrolls by. */}
        {days(upToNow)}
        {channel.gettingStarted && <GettingStartedEnd />}
        {channel.dm && <WantEnd step="dm" className="px-4 pt-3 md:px-5" />}
        {barId !== undefined && <ChannelReplyBar lastId={barId} loaded={reply} onOpenThread={(id) => openThread(id)} />}
        {isDaily && !hasToday && (
          <div className="px-4 pt-3 md:px-5">
            <Button variant="outline" size="sm" onClick={writeToday}>
              Write today’s note
            </Button>
          </div>
        )}
        {isDaily && <FirstLine onOpen={writeToday} />}
        {/* In a DM, landing here stops above the ask box, not behind it. */}
        <div ref={now} data-land={landId === undefined ? 'end' : undefined} className={cn(isAgent && 'scroll-mb-[calc(env(safe-area-inset-bottom)+4.75rem)]')} />
        {days(ahead)}
        {topId && <div ref={space} data-land-space="" aria-hidden />}
        {!hydrated && <script nonce={router.options.ssr?.nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: LAND }} />}
        {/* Scrolled away: an arrow to the latest message (#daily: to today, up from the days ahead).
            At the right, beside the text where there's room; in the Journal, above the phone's floating mic;
            in a DM, above the ask box. */}
        {messages.length > 0 && <JumpToNow now={now} isDaily={isDaily} isAgent={isAgent} />}
      </div>
      {channel.dm && <AskBox key={`${channel.id}:${suggested}`} channel={channel.id} who={channel.dm.label} threadOpen={threadOpen} onAsked={(id) => openThread(id)} />}
    </div>
  )
}

/** The arrow, a component of its own: scrolling past the end draws only it, not every post again. */
function JumpToNow({ now, isDaily, isAgent }: { now: React.RefObject<HTMLDivElement | null>; isDaily: boolean; isAgent: boolean }) {
  const nowAt = useSeen(now)
  if (nowAt === 'here') return null
  return (
    <div
      className={cn(
        'pointer-events-none sticky z-20 flex h-0 items-end justify-end pr-5',
        isAgent ? 'bottom-24' : 'bottom-[calc(env(safe-area-inset-bottom)+1rem)]',
        isDaily && 'max-md:bottom-[calc(env(safe-area-inset-bottom)+4.75rem)]',
      )}
    >
      <button
        type="button"
        aria-label={isDaily ? 'Jump to today' : 'Jump to the latest message'}
        // At once in the Journal: its editors settle as they're passed, which would stop a smooth scroll halfway.
        onClick={() => now.current?.scrollIntoView({ block: 'end', behavior: isDaily ? 'instant' : 'smooth' })}
        className="pointer-events-auto flex size-10 @min-[58rem]:translate-x-16 items-center justify-center rounded-full border bg-background/95 text-foreground shadow-lg shadow-black/20 backdrop-blur-md transition-colors hover:bg-accent animate-in fade-in zoom-in-90"
      >
        {nowAt === 'above' ? <ArrowUp className="size-5" strokeWidth={2.25} /> : <ArrowDown className="size-5" strokeWidth={2.25} />}
      </button>
    </div>
  )
}

/** Where the element (a point in a list) is: on screen or nearly ('here'), or scrolled past ('above')
 * or not yet reached ('below'). Watched against whatever scrolls it (the window on a phone, the pane
 * or the channel's column on a computer). */
function useSeen(ref: React.RefObject<HTMLElement | null>) {
  const [at, setAt] = useState<'here' | 'above' | 'below'>('here')
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let root: HTMLElement | null = el.parentElement
    while (root && !/(auto|scroll)/.test(getComputedStyle(root).overflowY)) root = root.parentElement
    const io = new IntersectionObserver(
      ([e]) => setAt(e.isIntersecting ? 'here' : e.boundingClientRect.top < (e.rootBounds?.top ?? 0) ? 'above' : 'below'),
      {
      root: root ?? null,
        rootMargin: '0px 0px 160px 0px',
      },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [ref])
  return at
}

const safeDecode = (h: string) => {
  try {
    return decodeURIComponent(h)
  } catch {
    return h
  }
}
