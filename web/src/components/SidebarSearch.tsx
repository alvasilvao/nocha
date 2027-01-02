// Search (routes/search.tsx): the box, and under it the matching channels and folders (by name), notes and
// messages (every channel); names close to it when there's none; and a way to ask an agent instead.
import { sendKeys } from '#/lib/change-key'
import { Link, useLoaderData, useRouter } from '@tanstack/react-router'
import type { LinkProps } from '@tanstack/react-router'
import { Search, X } from 'lucide-react'
import { NoteSign } from '#/components/NoteSign'
import { FolderMark } from '#/components/FolderMark'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { ChannelIcon } from '#/components/ChannelIcon'
import { JournalMark } from '#/components/JournalMark'
import { ThreadMark } from '#/components/ThreadMark'
import { AgentIcon } from '#/components/AgentIcon'
import { IconTile } from '#/components/IconTile'
import { NoteListLink } from '#/components/NoteListLink'
import { PageMenu, RowMenu, heldRow } from '#/components/RowMenu'
import { usePostMenu } from '#/components/post-menu'
import { useChannelMenu, useChannelNow } from '#/components/channel-menu'
import { FolderMenu, NoteMenu, useAllNotes } from '#/components/note-actions'
import type { Notes, Tree } from '#/components/note-actions'
import { channelWords } from '#/lib/channel-named'
import { ask } from '#/functions/agent'
import type { ChannelSummary } from '#/functions/channels'
import { searchMessages } from '#/functions/messages'
import type { SearchHit } from '#/functions/messages'
import { noteSlug } from '#/lib/note-links'
import { searchNotes } from '#/functions/notes'
import type { NoteHit } from '#/functions/notes'
import { channelLink } from '#/lib/channel-link'
import { useTypeToStart } from '#/hooks/use-type-to-start'
import { loadChannelWorkers } from '#/hooks/use-channel-workers'
import { useAssistant } from '#/hooks/use-assistant'
import { DM_CHANNEL } from '#/lib/dm'
import { closeNames, folderHits, plainFolders } from '#/lib/find-names'
import { errorText } from '#/lib/errors'
import { failed } from '#/lib/notice'
import { noteLink } from '#/lib/note-place'
import { onReachable } from '#/lib/offline'
import { channelHits } from '#/lib/switcher'
import { cn } from '#/lib/utils'
import { useChannelNamed } from '#/hooks/use-channel-named'
import { noteName } from '#/lib/post-title'

const markCls = '[&_mark]:rounded-sm [&_mark]:bg-warning/30 [&_mark]:px-0.5 [&_mark]:text-foreground'

export function SearchBox({ query, setQuery, autoFocus }: { query: string; setQuery: (q: string) => void; autoFocus?: boolean }) {
  const box = useRef<HTMLInputElement>(null)
  useTypeToStart(box)
  return (
    <label className="mx-4 mb-2 flex items-center gap-2 rounded-lg border bg-background px-3 py-1.5 text-sm focus-within:border-ring">
      <Search className="size-4 shrink-0 text-muted-foreground" />
      <input
        ref={box}
        type="text"
        data-search-box
        enterKeyHint="search"
        autoFocus={autoFocus}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
        placeholder="Search messages and notes"
        className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground md:text-sm"
      />
      {query && (
        <button onClick={() => setQuery('')} aria-label="Clear search" className="text-muted-foreground hover:text-foreground">
          <X className="size-4" />
        </button>
      )}
    </label>
  )
}

export function SearchResults({ query, channels: all, tree, canAsk }: { query: string; channels: ChannelSummary[]; tree: Tree; canAsk: boolean }) {
  const named = useChannelNamed()
  const postMenu = usePostMenu()
  const [results, setResults] = useState<{ query: string; messages: SearchHit[]; notes: (NoteHit & { thread?: { channel: string; postId: number } })[] } | null>(null)

  const menus = useAllNotes()
  const channels = useMemo(() => channelHits(all, query), [all, query])
  const plain = useMemo(() => plainFolders(tree.folders, tree.channels), [tree.folders, tree.channels])
  const folders = useMemo(() => folderHits(plain, query), [plain, query])
  const [error, setError] = useState<{ query: string; text: string } | null>(null)
  // Goes up to search again: a failed one, once Nocha's back or on a tap.
  const [again, setAgain] = useState(0)
  // The last words' results stay up while the new ones are looked for, but say nothing about these.
  const searched = results?.query === query
  const empty = !!results && !results.messages.length && !results.notes.length && !channels.length && !folders.length
  const none = empty && searched
  const close = useMemo(() => (none ? closeNames(query, { notes: tree.notes, folders: plain, channels: all }) : []), [none, query, tree.notes, plain, all])

  // A moment after the last key.
  useEffect(() => {
    let stale = false
    const t = setTimeout(async () => {
      try {
        const [messages, notes] = await Promise.all([searchMessages({ data: query }), searchNotes({ data: query })])
        if (stale) return
        setResults({ query, messages, notes: notes.slice(0, 10) })
        setError(null)
      } catch (e) {
        if (!stale) setError({ query, text: errorText(e) })
      }
    }, 200)
    return () => {
      stale = true
      clearTimeout(t)
    }
  }, [query, again])
  const failedNow = error?.query === query
  useEffect(() => (failedNow ? onReachable(() => setAgain((n) => n + 1)) : undefined), [failedNow])

  if (failedNow)
    return (
      <div className="px-4 py-6 text-center text-sm text-muted-foreground">
        <p>Couldn’t search: {error.text}</p>
        <button onClick={() => (setError(null), setAgain((n) => n + 1))} className="mt-2 text-primary underline max-md:py-2">
          Try again
        </button>
      </div>
    )
  if (!results || (empty && !searched)) return <p className="px-4 py-6 text-center text-sm text-muted-foreground">Searching…</p>
  const { messages, notes } = results
  if (none)
    return (
      <div className="pb-6">
        <p className="px-4 py-6 text-center text-sm text-muted-foreground">Nothing found for “{query}”.</p>
        {close.length > 0 && <Heading>Did you mean</Heading>}
        {close.map((c) =>
          c.kind === 'note' ? (
            <NoteMenu<HTMLAnchorElement> key={c.key} note={c.note!} notes={menus}>
              {(ref, menuOpen) => <NameRow ref={ref} menuOpen={menuOpen} to={noteLink(c.note!.id, tree.posts[c.note!.id])} icon={<NoteSign id={c.note!.id} />} name={c.name} detail={c.note!.folder} />}
            </NoteMenu>
          ) : c.kind === 'folder' ? (
            <FolderRow key={c.key} folder={c.folder!} menus={menus} />
          ) : (
            <PageMenu key={c.key} title={c.name}>
              {(ref, menuOpen) => <NameRow ref={ref} menuOpen={menuOpen} to={channelLink(c.channel!)} icon={c.channel === 'journal' ? <JournalMark /> : <ChannelIcon />} name={c.name} detail="Channel" />}
            </PageMenu>
          ),
        )}
        {canAsk && <AskNotes query={query} />}
      </div>
    )

  return (
    <div className="pb-6">
      {channels.length > 0 && (
        <>
          <Heading>Channels</Heading>
          {channels.map((c) => (
            <ChannelHit key={c.id} channel={c} />
          ))}
        </>
      )}
      {folders.length > 0 && (
        <>
          <Heading>Folders</Heading>
          {folders.map((f) => (
            <FolderRow key={f} folder={f} menus={menus} />
          ))}
        </>
      )}
      {notes.length > 0 && (
        <>
          <Heading>Notes</Heading>
          {notes.map((n) => {
            const look = cn(heldRow, 'mx-2 flex flex-col gap-0.5 rounded-lg px-2 py-1.5 transition-colors hover:bg-accent')
            const sign = 'mr-1.5 inline size-4 align-[-0.2em] text-muted-foreground'
            const words = (
              <>
                <span className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="truncate font-medium">
                    {n.thread ? <ThreadMark aria-hidden className={sign} /> : <NoteSign id={n.id} aria-hidden className={sign} />}
                    {n.thread ? `Thread on ${noteName(n.title)}` : noteName(n.title)}
                  </span>
                  {n.folder && <span className="max-w-[50%] shrink-0 truncate text-xs text-muted-foreground">{n.folder}</span>}
                </span>
                {n.snippet && (
                  <span
                    className={`line-clamp-2 text-xs leading-snug text-muted-foreground ${markCls}`}
                    // Escaped on the server; only <mark> is added.
                    dangerouslySetInnerHTML={{ __html: n.snippet }}
                  />
                )}
              </>
            )
            const row = (ref: React.RefObject<HTMLAnchorElement | null>, menuOpen: boolean) => {
              const menu = menuOpen ? '' : undefined
              // A thread's note: open the thread.
              return n.thread ? (
                <Link ref={ref} data-menu={menu} {...channelLink(n.thread.channel, n.thread.postId)} className={look}>
                  {words}
                </Link>
              ) : (
                <NoteListLink ref={ref} data-menu={menu} id={n.id} className={look}>
                  {words}
                </NoteListLink>
              )
            }
            // A thread's note opens the thread: not a note to rename or move.
            return n.thread ? (
              <PageMenu key={n.id} title={`Thread on ${noteName(n.title)}`}>{row}</PageMenu>
            ) : (
              <NoteMenu<HTMLAnchorElement> key={n.id} note={n} notes={menus}>{row}</NoteMenu>
            )
          })}
        </>
      )}
      {messages.length > 0 && (
        <>
          <Heading>
            Messages {messages.length === 50 ? '(first 50)' : `(${messages.length})`}
          </Heading>
          {messages.map((h) => (
            <RowMenu<HTMLAnchorElement> key={h.id} model={{ title: `${h.authorName} in ${named(h.channel.name)}`, ...postMenu(h.id, named(h.channel.name)) }}>
            {(ref, menuOpen) => (
            <Link
              ref={ref}
              data-menu={menuOpen ? '' : undefined}
              {...channelLink(h.channel.name)}
              search={{ at: h.id }}
              hash={`m${h.id}`}
              className={cn(heldRow, 'mx-2 flex gap-2.5 rounded-lg px-2 py-2 transition-colors hover:bg-accent')}
            >
              <IconTile icon={h.channel.icon} size="sm" seed={h.channel.id} />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex items-baseline justify-between gap-2 text-xs text-muted-foreground">
                  <span className="truncate">
                    <span className="font-medium text-foreground">{named(h.channel.name)}</span> · {h.authorName}
                  </span>
                  <span className="shrink-0 tabular-nums">{h.when}</span>
                </span>
                <span
                  className={`line-clamp-3 text-sm leading-snug ${markCls}`}
                  // Escaped on the server; only <mark> is added.
                  dangerouslySetInnerHTML={{ __html: h.snippet }}
                />
              </span>
            </Link>
            )}
            </RowMenu>
          ))}
        </>
      )}
      {canAsk && <AskNotes query={query} />}
    </div>
  )
}

/** A result that's only a name, and where it is. */
function NameRow({ ref, menuOpen, to, icon, name, detail }: { ref: React.RefObject<HTMLAnchorElement | null>; menuOpen: boolean; to: LinkProps; icon: React.ReactNode; name: string; detail?: string }) {
  return (
    <Link {...to} ref={ref} data-menu={menuOpen ? '' : undefined} className={cn(heldRow, 'mx-2 flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm transition-colors hover:bg-accent [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground')}>
      {icon}
      <span className="truncate font-medium">{name}</span>
      {detail && <span className="ml-auto max-w-[50%] shrink-0 truncate text-xs text-muted-foreground">{detail}</span>}
    </Link>
  )
}

function FolderRow({ folder, menus }: { folder: string; menus: Notes }) {
  const name = folder.slice(folder.lastIndexOf('/') + 1)
  return (
    <FolderMenu<HTMLAnchorElement> folder={{ name, path: folder }} notes={menus}>
      {(ref, menuOpen) => (
        <NameRow
          ref={ref}
          menuOpen={menuOpen}
          to={{ to: '/folders/$', params: { _splat: noteSlug(folder) }, search: {} }}
          icon={<FolderMark />}
          name={name}
          detail={folder.includes('/') ? folder.slice(0, folder.lastIndexOf('/')) : undefined}
        />
      )}
    </FolderMenu>
  )
}

/** A channel or DM found, with the menu its row in the side panel has. */
function ChannelHit({ channel }: { channel: ChannelSummary }) {
  const c = useChannelNow(channel)
  const inSection = useLoaderData({ from: '__root__', select: (d) => d.sections?.find((s) => s.items.some((i) => i.kind === 'channel' && i.ref === c.id)) })
  const model = useChannelMenu(c, { first: true, inSection })
  return (
    <RowMenu<HTMLAnchorElement> model={model} onOpen={loadChannelWorkers}>
      {(ref, menuOpen) => (
        <Link ref={ref} data-menu={menuOpen ? '' : undefined} {...channelLink(c.name)} className={cn(heldRow, 'mx-2 flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm transition-colors hover:bg-accent')}>
          <IconTile icon={c.dm?.icon ?? c.icon} size="sm" seed={c.id} />
          <span className="truncate font-medium">{channelWords(c.name, c.dm?.label)}</span>
          {c.dm && <span className="shrink-0 text-xs text-muted-foreground">Direct message</span>}
        </Link>
      )}
    </RowMenu>
  )
}

/**
 * When words aren't enough: what's typed, as a question to the default agent in its DM, about my notes. Its
 * thread opens, where the answer comes. Only on a tap: each one is a run of the agent.
 */
function AskNotes({ query }: { query: string }) {
  const router = useRouter()
  const who = useAssistant()
  const [asking, setAsking] = useState(false)
  const [keys] = useState(sendKeys)
  const go = async () => {
    if (asking) return
    setAsking(true)
    try {
      const r = await ask({ data: { text: `Look in my notes: ${query.trim()}`, key: keys.of(query.trim()) } })
      keys.sent()
      if (r.error) toast.error(r.error)
      await router.navigate(channelLink(DM_CHANNEL, r.id))
    } catch (e) {
      failed(e, 'Couldn’t ask')
      setAsking(false)
    }
  }
  return (
    <button
      type="button"
      onClick={go}
      disabled={asking}
      className="mx-4 mt-4 flex w-[calc(100%-2rem)] items-center gap-3 rounded-lg border px-3 py-2.5 text-left text-sm transition-colors hover:bg-accent disabled:opacity-60"
    >
      <span className="text-lg"><AgentIcon icon={who.icon} /></span>
      <span className="min-w-0">
        <span className="block font-medium">{asking ? `Asking ${who.label}…` : `Ask ${who.label} to look in your notes`}</span>
        <span className="block truncate text-xs text-muted-foreground">“{query.trim()}”. It answers in a thread, with links.</span>
      </span>
    </button>
  )
}

function Heading({ children }: { children: React.ReactNode }) {
  return <div className="mx-4 mt-3 mb-1 text-xs font-medium text-muted-foreground">{children}</div>
}
