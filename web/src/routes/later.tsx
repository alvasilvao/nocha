import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { AlarmClock, Archive, ArchiveRestore, Check, ExternalLink, FileText, MoreHorizontal, Plus, RotateCcw, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { IconTile } from '#/components/IconTile'
import { remindChoices, whenLabel } from '#/components/MessageMenu'
import { Empty, PaneHeader } from '#/components/PaneHeader'
import { DoneSection, useDoneNow, useSetDone } from '#/components/SavedList'
import { keysTaken } from '#/hooks/use-type-to-start'
import { Button } from '#/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { getSaved, keepSavedText, readLaterSeen, setSavedArchived, setSavedReminder } from '#/functions/saved'
import type { SavedItem } from '#/functions/saved'
import { cn } from '#/lib/utils'
import { failed, savedOffline } from '#/lib/notice'
import { noteSlug } from '#/lib/note-links'
import { useOffline } from '#/lib/offline'
import { discard, enqueue, useOutbox, useOutboxEvents } from '#/lib/outbox'
import type { Op } from '#/lib/outbox'
import { readTyped } from '#/lib/share'

// Links you long-pressed in a channel, shared from another app or added here: to read, archived (put away without reading)
// and read. Only the ✓ marks one read (and ↺ puts it back); opening a link doesn't change it. ⋯: a
// reminder (it comes back on top with a push, server/later.server.ts) or the archive.
export const Route = createFileRoute('/later')({
  loader: () => getSaved({ data: 'read' }),
  head: () => ({ meta: [{ title: 'Read later · Nocha' }] }),
  component: LaterPage,
})

function LaterPage() {
  const loaded = Route.useLoaderData()
  // On screen: its reminders' notifications are read (a POST: not by a link from elsewhere).
  useEffect(() => {
    void readLaterSeen().catch(() => {})
  }, [])
  const setDone = useSetDone()
  // Marked read (or back) offline: shown where it'll be once sent.
  const doneNow = useDoneNow()
  const all = [...loaded.open, ...loaded.archived, ...loaded.done]
  const open = all.filter((i) => !doneNow(i) && !i.archived)
  const archived = all.filter((i) => !doneNow(i) && i.archived)
  const done = all.filter((i) => doneNow(i))

  return (
    <div>
      <PaneHeader title="Read later" icon={<IconTile icon="📖" size="sm" />}>
        {open.length > 0 && <span className="text-sm text-muted-foreground tabular-nums">{open.length} to read</span>}
      </PaneHeader>
      <div className="pb-[30vh]">
        <AddBox />
        {open.length === 0 && <Empty>Nothing saved. Add a link above, long-press one in a message, or write #later beside one in your Journal.</Empty>}
        <div className="mt-2 divide-y">
          {open.map((item) => (
            <LinkRow key={item.id} item={item} onDone={() => setDone(item, true)} />
          ))}
        </div>

        <DoneSection label="Archived" count={archived.length}>
          {archived.map((item) => (
            <LinkRow key={item.id} item={item} onDone={() => setDone(item, true)} />
          ))}
        </DoneSection>

        <DoneSection label="Read" count={done.length}>
          {done.map((item) => (
            <LinkRow key={item.id} item={item} read onReopen={() => setDone(item, false)} />
          ))}
        </DoneSection>
      </div>
    </div>
  )
}

/**
 * Paste a link and press Enter (or +): it goes on the list, its title and text following once the
 * page is fetched. Through the outbox, as on To-do: offline, it waits under the box until it's sent.
 */
function AddBox() {
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const pending = useOutbox().filter((o) => o.kind === 'later-add')
  const offline = useOffline()
  const input = useRef<HTMLInputElement>(null)
  useOutboxEvents(
    undefined,
    useCallback((op: Op, why: string) => {
      if (op.kind === 'later-add') toast.error(`Couldn’t add ${op.url}: ${why}`)
    }, []),
  )

  // A link pasted anywhere on the page goes in the box, to add with Enter.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const url = !e.defaultPrevented && !keysTaken(e.target) && readTyped(e.clipboardData?.getData('text/plain').trim() ?? '')
      if (!url) return
      e.preventDefault()
      setText(url)
      setError('')
      input.current?.focus()
    }
    document.addEventListener('paste', onPaste)
    return () => document.removeEventListener('paste', onPaste)
  }, [])

  const add = async () => {
    const typed = text.trim()
    if (!typed) return
    const url = readTyped(typed)
    if (!url) return setError('That isn’t a web address. Paste one link at a time.')
    setText('')
    input.current?.focus()
    try {
      if ((await enqueue({ kind: 'later-add', url })) === 'queued') savedOffline('Link kept on this device')
    } catch (e) {
      setText((cur) => (cur.trim() ? cur : typed))
      failed(e, 'Couldn’t add the link')
    }
  }

  return (
    <>
      <form
        className="mx-3 mt-3 flex items-center gap-1 rounded-xl border bg-card py-1 pr-1 pl-3 focus-within:ring-2 focus-within:ring-ring/40"
        onSubmit={(e) => {
          e.preventDefault()
          void add()
        }}
      >
        {/* Not type="url": the browser would refuse an address without https:// with its own box. */}
        <input
          ref={input}
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setError('')
          }}
          placeholder="Add a link…"
          aria-label="New link"
          aria-invalid={Boolean(error)}
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="done"
          className="min-w-0 flex-1 bg-transparent py-1.5 text-[16px] outline-none placeholder:text-muted-foreground"
        />
        {text.trim() && (
          <Button type="submit" size="icon-sm" aria-label="Add">
            <Plus />
          </Button>
        )}
      </form>
      {error && (
        <p role="alert" className="mx-4 mt-1.5 text-sm text-destructive">
          {error}
        </p>
      )}
      {pending.length > 0 && (
        <ul className="mx-3 mt-2 divide-y rounded-xl border border-dashed bg-card">
          {pending.map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-3 py-2.5 text-muted-foreground">
              <span className="min-w-0 flex-1 truncate">{p.url}</span>
              {offline && (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  className="-my-1"
                  aria-label="Don't add it"
                  onClick={() => p.id !== undefined && void discard(p.id)}
                >
                  <X />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

function LinkRow({
  item,
  read = false,
  onDone,
  onReopen,
}: {
  item: SavedItem
  read?: boolean
  onDone?: () => void
  onReopen?: () => void
}) {
  const [broken, setBroken] = useState(false)
  const remind = item.remind && !read ? item.remind : null
  return (
    <div className={cn('flex items-center gap-3 px-4 py-3', remind?.fired && 'bg-warning/10')}>
      <Opens item={item}>
        {item.image && !broken ? (
          <img
            src={item.image}
            alt=""
            // With the row, not after it: a kept picture (public/sw.js) shows at once.
            decoding="sync"
            referrerPolicy="no-referrer"
            onError={() => setBroken(true)}
            className={cn('size-12 shrink-0 rounded-md border object-cover', read && 'opacity-60')}
          />
        ) : (
          <IconTile icon={item.channel?.icon ?? '🔗'} size="sm" seed={item.channel?.id} />
        )}
        <span className="flex min-w-0 flex-col">
          <span className={cn('line-clamp-2 leading-snug font-medium', read && 'text-muted-foreground')}>{item.preview}</span>
          <span className="truncate text-xs text-muted-foreground">
            {remind && (
              <span className={cn('mr-1', remind.fired && 'font-medium text-foreground')}>
                ⏰ {remind.fired ? 'Reminded' : whenLabel(remind.at)} ·
              </span>
            )}
            {item.domain} · {item.channel && `#${item.channel.name} · `}{item.savedWhen}
          </span>
        </span>
      </Opens>
      {item.article && item.url && (
        <Button size="icon-sm" variant="ghost" asChild>
          <a href={item.url} target="_blank" rel="noopener noreferrer" aria-label="Open the original page">
            <ExternalLink />
          </a>
        </Button>
      )}
      {read ? (
        <Button size="icon-sm" variant="ghost" aria-label="Back on Read later" onClick={onReopen}>
          <RotateCcw />
        </Button>
      ) : (
        <>
          <RowMenu item={item} />
          <Button size="icon-sm" variant="ghost" aria-label="Mark read" onClick={() => onDone?.()}>
            <Check />
          </Button>
        </>
      )}
    </div>
  )
}

/** A row opens the link's text in Nocha when it's kept, else the page. */
function Opens({ item, children }: { item: SavedItem; children: React.ReactNode }) {
  const look = 'flex min-w-0 flex-1 items-center gap-3'
  return item.article ? (
    <Link to="/notes/$" params={{ _splat: noteSlug(item.article) }} className={look}>
      {children}
    </Link>
  ) : (
    <a href={item.url ?? undefined} target="_blank" rel="noopener noreferrer" className={look}>
      {children}
    </a>
  )
}

/** ⋯ on a link to read: a reminder, or the archive (and back). */
function RowMenu({ item }: { item: SavedItem }) {
  const router = useRouter()
  const act = async (f: () => Promise<unknown>, said: string, icon: string, undo?: () => Promise<unknown>) => {
    try {
      await f()
    } catch (e) {
      failed(e)
      return
    }
    void router.invalidate()
    toast(said, {
      icon,
      action: undo ? { label: 'Undo', onClick: () => void undo().then(() => router.invalidate()) } : undefined,
    })
  }
  const remindAt = (at: number) =>
    act(
      () => setSavedReminder({ data: { id: item.id, at } }),
      `Reminder set for ${whenLabel(at)}`,
      '⏰',
      () => setSavedReminder({ data: { id: item.id, at: item.remind && !item.remind.fired ? item.remind.at : null } }),
    )
  const archive = (on: boolean) =>
    act(
      () => setSavedArchived({ data: { id: item.id, on } }),
      on ? 'Archived' : 'Back on Read later',
      on ? '🗄️' : '📖',
      () => setSavedArchived({ data: { id: item.id, on: !on } }),
    )

  const keepText = async () => {
    try {
      const { article } = await keepSavedText({ data: { id: item.id } })
      toast(article ? 'Text saved' : 'No article text found on that page', { icon: '📄' })
    } catch (e) {
      failed(e)
      return
    }
    void router.invalidate()
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="icon-sm" variant="ghost" aria-label="More for this link">
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-52">
        <DropdownMenuLabel className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <AlarmClock className="size-3.5" /> Remind me
        </DropdownMenuLabel>
        {remindChoices().map((c) => (
          <DropdownMenuItem key={c.label} onSelect={() => void remindAt(c.at.getTime())}>
            {c.label}
            <span className="ml-auto pl-3 text-xs text-muted-foreground">{whenLabel(c.at.getTime())}</span>
          </DropdownMenuItem>
        ))}
        {item.remind && (
          <DropdownMenuItem
            onSelect={() =>
              void act(() => setSavedReminder({ data: { id: item.id, at: null } }), 'Reminder removed', '⏰', () =>
                setSavedReminder({ data: { id: item.id, at: item.remind!.at } }),
              )
            }
          >
            Remove the reminder
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        {!item.article && (
          <DropdownMenuItem onSelect={() => void keepText()}>
            <FileText /> Save the text
          </DropdownMenuItem>
        )}
        {item.archived ? (
          <DropdownMenuItem onSelect={() => void archive(false)}>
            <ArchiveRestore /> Back on Read later
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem onSelect={() => void archive(true)}>
            <Archive /> Archive
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
