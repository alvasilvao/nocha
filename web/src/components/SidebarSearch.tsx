// Search (routes/search.tsx): the box, and under it the matching channels and folders (by name), notes and
// messages (every channel); names close to it when there's none; and a way to ask an agent instead.
import { Link, useRouter } from '@tanstack/react-router'
import type { LinkProps } from '@tanstack/react-router'
import { FileText, Folder, Hash, Search, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { IconTile } from '#/components/IconTile'
import type { Tree } from '#/components/note-actions'
import { ask } from '#/functions/agent'
import type { ChannelSummary } from '#/functions/channels'
import { searchMessages } from '#/functions/messages'
import type { SearchHit } from '#/functions/messages'
import { noteSlug } from '#/lib/note-links'
import { searchNotes } from '#/functions/notes'
import type { NoteHit } from '#/functions/notes'
import { channelLink } from '#/lib/channel-link'
import { useTypeToStart } from '#/hooks/use-type-to-start'
import { useAssistant } from '#/hooks/use-assistant'
import { DM_CHANNEL } from '#/lib/dm'
import { closeNames, folderHits, plainFolders } from '#/lib/find-names'
import { errorText } from '#/lib/errors'
import { failed } from '#/lib/notice'
import { noteLink } from '#/lib/note-place'
import { onReachable } from '#/lib/offline'
import { channelHits } from '#/lib/switcher'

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
  const [results, setResults] = useState<{ query: string; messages: SearchHit[]; notes: (NoteHit & { thread?: { channel: string; postId: number } })[] } | null>(null)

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
            <NameRow key={c.key} to={noteLink(c.note!.id, tree.posts[c.note!.id])} icon={<FileText />} name={c.name} detail={c.note!.folder} />
          ) : c.kind === 'folder' ? (
            <FolderRow key={c.key} folder={c.folder!} />
          ) : (
            <NameRow key={c.key} to={channelLink(c.channel!)} icon={<Hash />} name={c.name} detail="Channel" />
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
            <Link key={c.id} {...channelLink(c.name)} className="mx-2 flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm transition-colors hover:bg-accent">
              <IconTile icon={c.dm?.icon ?? c.icon} size="sm" seed={c.id} />
              <span className="truncate font-medium">{c.dm ? c.dm.label : `# ${c.name}`}</span>
              {c.dm && <span className="shrink-0 text-xs text-muted-foreground">Direct message</span>}
            </Link>
          ))}
        </>
      )}
      {folders.length > 0 && (
        <>
          <Heading>Folders</Heading>
          {folders.map((f) => (
            <FolderRow key={f} folder={f} />
          ))}
        </>
      )}
      {notes.length > 0 && (
        <>
          <Heading>Notes</Heading>
          {notes.map((n) => (
            <Link
              key={n.id}
              // A thread's note: open the thread.
              {...(n.thread
                ? channelLink(n.thread.channel, n.thread.postId)
                : { to: '/notes/$', params: { _splat: noteSlug(n.id) }, search: {} })}
              className="mx-2 flex flex-col gap-0.5 rounded-lg px-2 py-1.5 transition-colors hover:bg-accent"
            >
              <span className="flex items-baseline justify-between gap-2 text-sm">
                <span className="truncate font-medium">
                  {n.thread ? '💬' : '📝'} {n.thread ? `Thread on ${n.title}` : n.title}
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
            </Link>
          ))}
        </>
      )}
      {messages.length > 0 && (
        <>
          <Heading>
            Messages {messages.length === 50 ? '(first 50)' : `(${messages.length})`}
          </Heading>
          {messages.map((h) => (
            <Link
              key={h.id}
              {...channelLink(h.channel.name)}
              search={{ at: h.id }}
              hash={`m${h.id}`}
              className="mx-2 flex gap-2.5 rounded-lg px-2 py-2 transition-colors hover:bg-accent"
            >
              <IconTile icon={h.channel.icon} size="sm" seed={h.channel.id} />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex items-baseline justify-between gap-2 text-xs text-muted-foreground">
                  <span className="truncate">
                    <span className="font-medium text-foreground"># {h.channel.name}</span> · {h.authorName}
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
          ))}
        </>
      )}
      {canAsk && <AskNotes query={query} />}
    </div>
  )
}

/** A result that's only a name, and where it is. */
function NameRow({ to, icon, name, detail }: { to: LinkProps; icon: React.ReactNode; name: string; detail?: string }) {
  return (
    <Link {...to} className="mx-2 flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm transition-colors hover:bg-accent [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground">
      {icon}
      <span className="truncate font-medium">{name}</span>
      {detail && <span className="ml-auto max-w-[50%] shrink-0 truncate text-xs text-muted-foreground">{detail}</span>}
    </Link>
  )
}

const FolderRow = ({ folder }: { folder: string }) => (
  <NameRow
    to={{ to: '/folders/$', params: { _splat: noteSlug(folder) }, search: {} }}
    icon={<Folder />}
    name={folder.slice(folder.lastIndexOf('/') + 1)}
    detail={folder.includes('/') ? folder.slice(0, folder.lastIndexOf('/')) : undefined}
  />
)

/**
 * When words aren't enough: what's typed, as a question to the default agent in its DM, about my notes. Its
 * thread opens, where the answer comes. Only on a tap: each one is a run of the agent.
 */
function AskNotes({ query }: { query: string }) {
  const router = useRouter()
  const who = useAssistant()
  const [asking, setAsking] = useState(false)
  const go = async () => {
    if (asking) return
    setAsking(true)
    try {
      const r = await ask({ data: { text: `Look in my notes: ${query.trim()}` } })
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
      <span className="text-lg">{who.icon}</span>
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
