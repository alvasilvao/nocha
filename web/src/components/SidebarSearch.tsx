// Search (routes/search.tsx): the box, and under it the matching channels (by name), notes and messages (every channel).
import { Link } from '@tanstack/react-router'
import { Search, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { IconTile } from '#/components/IconTile'
import type { ChannelSummary } from '#/functions/channels'
import { searchMessages } from '#/functions/messages'
import type { SearchHit } from '#/functions/messages'
import { noteSlug } from '#/lib/note-links'
import { searchNotes } from '#/functions/notes'
import type { NoteHit } from '#/functions/notes'
import { channelLink } from '#/lib/channel-link'
import { channelHits } from '#/lib/switcher'

const markCls = '[&_mark]:rounded-sm [&_mark]:bg-warning/30 [&_mark]:px-0.5 [&_mark]:text-foreground'

export function SearchBox({ query, setQuery, autoFocus }: { query: string; setQuery: (q: string) => void; autoFocus?: boolean }) {
  return (
    <label className="mx-4 mb-2 flex items-center gap-2 rounded-lg border bg-background px-3 py-1.5 text-sm focus-within:border-ring">
      <Search className="size-4 shrink-0 text-muted-foreground" />
      <input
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

export function SearchResults({ query, channels: all }: { query: string; channels: ChannelSummary[] }) {
  const [results, setResults] = useState<{ messages: SearchHit[]; notes: (NoteHit & { thread?: { channel: string; postId: number } })[] } | null>(null)

  const channels = useMemo(() => channelHits(all, query), [all, query])

  // A moment after the last key.
  useEffect(() => {
    let stale = false
    const t = setTimeout(async () => {
      const [messages, notes] = await Promise.all([searchMessages({ data: query }), searchNotes({ data: query })])
      if (!stale) setResults({ messages, notes: notes.slice(0, 10) })
    }, 200)
    return () => {
      stale = true
      clearTimeout(t)
    }
  }, [query])

  if (!results) return <p className="px-4 py-6 text-center text-sm text-muted-foreground">Searching…</p>
  const { messages, notes } = results
  if (!messages.length && !notes.length && !channels.length)
    return <p className="px-4 py-6 text-center text-sm text-muted-foreground">Nothing found for “{query}”.</p>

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
                {n.folder && <span className="shrink-0 truncate text-xs text-muted-foreground">{n.folder}</span>}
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
    </div>
  )
}

function Heading({ children }: { children: React.ReactNode }) {
  return <div className="mx-4 mt-3 mb-1 text-xs font-medium text-muted-foreground">{children}</div>
}
