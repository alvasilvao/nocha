import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { Plus, RotateCcw, RotateCw, X } from 'lucide-react'
import { useCallback, useRef, useState } from 'react'
import { toast } from 'sonner'
import { IconTile } from '#/components/IconTile'
import { NoteListLink } from '#/components/NoteListLink'
import { Empty, PaneHeader } from '#/components/PaneHeader'
import { RowMenu, heldRow } from '#/components/RowMenu'
import { DoneSection } from '#/components/SavedList'
import { useTodoMenu } from '#/components/todo-menu'
import { useTypeToStart } from '#/hooks/use-type-to-start'
import { useKeptText } from '#/lib/kept-text'
import { Button } from '#/components/ui/button'
import { DONE_PAGE, TODO_PAGE, getTodos } from '#/functions/todos'
import { undoCapture } from '#/functions/voice'
import type { TodoItem } from '#/functions/todos'
import { useOffline } from '#/lib/offline'
import { discard, enqueue, retry, useOutbox, useOutboxEvents } from '#/lib/outbox'
import type { Op, Sent } from '#/lib/outbox'
import { cn } from '#/lib/utils'
import { TodoSheet, useServerTodo } from '#/components/TodoEditor'
import { ymd } from '#/lib/dates'
import { daysBetween, remindChip, whenLabel } from '#/lib/todo-fields'
import { noteSlug } from '#/lib/note-links'

// Every open checkbox (`- [ ]`) in the notes: dated (📅) ones by deadline, the rest by note after Today's
// (getTodos in functions/todos.ts). Ticking one writes `- [x]` into its note. New ones come from the
// daily review (into today's note), long-pressing a message, typing `- [ ]` in any note, the box at
// the top here, or a voice capture (the mic's Task button, or start with "task"/"todo"). A long-press or a
// right-click on one has its menu (components/todo-menu.tsx): another day, edit, its note, delete.
export const Route = createFileRoute('/todo')({
  // ?upto=: how many open to-dos to show (TODO_PAGE at first; "Show more" adds a page).
  // ?done=: the same for the done ones (DONE_PAGE).
  validateSearch: (s: Record<string, unknown>): { upto?: number; done?: number } => {
    const size = (v: unknown) => {
      const n = Math.floor(Number(v))
      return Number.isFinite(n) && n > 0 ? n : undefined
    }
    const upto = size(s.upto)
    const done = size(s.done)
    return { ...(upto && { upto }), ...(done && { done }) }
  },
  loaderDeps: ({ search }) => ({ upto: search.upto, done: search.done }),
  loader: ({ deps }) => getTodos({ data: { upto: deps.upto, doneUpto: deps.done } }),
  head: () => ({ meta: [{ title: 'To-do · Nocha' }] }),
  component: TodoPage,
})

// Adding and ticking go through the outbox (lib/outbox.ts): sent at once when Nocha can be
// reached, kept on this device and sent later when it can't. Meanwhile they show from there.
const OFFLINE_NOTE = 'Saved on this device. It goes to Nocha when it can be reached.'
// Undo is offered for a change Nocha took within this long of it being made (not one sent later).
const UNDO_WINDOW_MS = 15_000

/** Ticks a to-do (done: true) or unticks it. */
function tick(item: TodoItem, done: boolean, undo = false) {
  void enqueue({ kind: 'todo-done', noteId: item.noteId, line: item.line, raw: item.raw, done, undo }).then(
    (r) => r === 'queued' && toast(OFFLINE_NOTE, { icon: '✅', id: 'todo-offline' }),
    () => toast.error("Couldn't update the note"),
  )
}

/** After a change Nocha took: the toast with Undo. A change it refused: why. */
function useTodoToasts() {
  const router = useRouter()
  const onSent = useCallback(
    ({ op, result }: Sent) => {
      if (Date.now() - op.at > UNDO_WINDOW_MS) return
      if (op.kind === 'todo-done' && !op.undo) {
        toast(op.done ? 'Done' : 'Back on To-do', {
          icon: '✅',
          action: {
            label: 'Undo',
            onClick: () => tick({ noteId: op.noteId, line: op.line, raw: result.raw, html: '', done: op.done }, !op.done, true),
          },
        })
      }
      if (op.kind === 'todo-add' && result.noteId) {
        const noteId = result.noteId
        toast('Added', {
          icon: '✅',
          action: {
            label: 'Undo',
            onClick: async () => {
              const u = await undoCapture({ data: { id: noteId, line: result.raw } }).catch(() => null)
              router.invalidate()
              if (!u?.ok) toast('It was changed since, so it stays')
            },
          },
        })
      }
    },
    [router],
  )
  const onFailed = useCallback((op: Op, error: string) => {
    if (op.kind === 'todo-done') toast.error(error || "Couldn't update the note")
    else if (op.kind === 'todo-add') toast.error(`Couldn't add “${op.text}”: ${error}`)
  }, [])
  useOutboxEvents(onSent, onFailed)
}

/** Links in a to-do to Nocha pages (/messages/…) open in place, without reloading the app. Its [[links]] to notes: hooks/use-open-note.ts. */
function useInternalLinks() {
  const router = useRouter()
  return (e: React.MouseEvent) => {
    const a = e.target instanceof Element ? e.target.closest('a[data-internal]') : null
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return
    e.preventDefault()
    // A reply opens its thread: ‹ there comes back here, not to its channel.
    router.history.push(a.getAttribute('href') ?? '/', { from: 'todo' })
  }
}

function TodoPage() {
  const { open, done, moreDone, count, left } = Route.useLoaderData()
  const upto = Route.useSearch({ select: (q) => q.upto ?? TODO_PAGE })
  const doneUpto = Route.useSearch({ select: (q) => q.done ?? DONE_PAGE })
  const onClick = useInternalLinks()
  const menuOf = useTodoMenu()
  useTodoToasts()
  // Ticks waiting to be sent: shown as ticked (or, unticked from Done, as back on the list soon).
  const queued = useOutbox()
  const waiting = (item: TodoItem, done: boolean) =>
    queued.some((o) => o.kind === 'todo-done' && o.done === done && o.noteId === item.noteId && o.raw === item.raw)

  return (
    <div>
      <PaneHeader title="To-do" icon={<IconTile icon="✅" size="sm" />}>
        {count > 0 && <span className="text-sm text-muted-foreground tabular-nums">{count} open</span>}
      </PaneHeader>
      <div className="pb-[30vh]" onClick={onClick}>
        <AddBox />
        {open.length === 0 && <Empty>Nothing to do.</Empty>}
        <div className="space-y-5 px-3 pt-3">
          {open.map((g, i) => (
            <section key={g.id}>
              {/* Around the notes' own lists, so the days after them don't read as more notes. */}
              {g.slug && !open[i - 1]?.slug && open.some((o) => !o.slug) && <p className="px-1 pb-3 font-semibold">No date</p>}
              {!g.slug && i > 0 && open[i - 1].slug && <p className="px-1 pb-3 font-semibold">Coming up</p>}
              <h2 className="px-1 pb-1.5 text-sm font-medium text-muted-foreground">
                {g.slug ? (
                  <NoteListLink id={g.slug} className="hover:text-foreground hover:underline underline-offset-4">
                    {g.title}
                  </NoteListLink>
                ) : (
                  g.title
                )}
              </h2>
              <ul className="divide-y rounded-xl border bg-card">
                {g.items.map((item) => (
                  <Row
                    key={`${item.noteId}:${item.line}:${item.raw}`}
                    item={item}
                    // Under a deadline, which note it's from; under a note, the heading says it.
                    showSource={!g.slug}
                    ticked={waiting(item, true)}
                    onTick={() => tick(item, true)}
                  />
                ))}
              </ul>
            </section>
          ))}
          {left > 0 && (
            <Link
              to="/todo"
              search={(q) => ({ ...q, upto: upto + TODO_PAGE })}
              replace
              resetScroll={false}
              className="block rounded-xl border bg-card px-4 py-3 text-center text-sm text-muted-foreground hover:text-foreground"
            >
              Show more ({left} not shown)
            </Link>
          )}
        </div>

        {done.length > 0 && <DoneSection label="Done">
          {done.map((item) => (
            <RowMenu<HTMLDivElement> key={`${item.noteId}:${item.line}`} model={menuOf({ item: { ref: item, fields: item.fields!, done: true }, onTick: () => tick(item, false) })}>
            {(ref, menuOpen) => (
            <div ref={ref} data-menu={menuOpen ? '' : undefined} className={cn(heldRow, 'flex items-center gap-3 px-4 py-2')}>
              <span className="w-20 shrink-0 truncate text-xs text-muted-foreground">{item.from}</span>
              <span
                className="md min-w-0 flex-1 truncate text-sm text-muted-foreground line-through"
                dangerouslySetInnerHTML={{ __html: item.html }}
              />
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="Put back on To-do"
                disabled={waiting(item, false)}
                onClick={() => tick(item, false)}
              >
                <RotateCcw />
              </Button>
            </div>
            )}
            </RowMenu>
          ))}
          {moreDone && (
            <Link
              to="/todo"
              search={(q) => ({ ...q, done: doneUpto + DONE_PAGE })}
              replace
              resetScroll={false}
              className="block px-4 py-3 text-center text-sm text-muted-foreground hover:text-foreground"
            >
              Show more
            </Link>
          )}
        </DoneSection>}
      </div>
    </div>
  )
}

/**
 * Type a to-do and press Enter (or +): it goes at the end of today's note. The box empties at
 * once and the to-do shows under it until today's note has it, or, offline, until it's sent.
 */
function AddBox() {
  const [text, setText] = useKeptText('todo')
  const pending = useOutbox().filter((o) => o.kind === 'todo-add')
  const offline = useOffline()
  const input = useRef<HTMLInputElement>(null)
  useTypeToStart(input)

  const add = async () => {
    const t = text.trim()
    if (!t) return
    setText('')
    input.current?.focus()
    const r = await enqueue({ kind: 'todo-add', text: t }).catch(() => null)
    if (!r) {
      setText((cur) => (cur.trim() ? cur : t))
      return toast.error("Couldn't add it to today's note")
    }
    if (r === 'queued') toast(OFFLINE_NOTE, { icon: '✅', id: 'todo-offline' })
  }

  return (
    <>
      <div className="mx-3 mt-3 flex items-center gap-1 rounded-xl border bg-card py-1 pr-1 pl-3 focus-within:ring-2 focus-within:ring-ring/40">
      <form
        className="flex min-w-0 flex-1 items-center gap-1"
        onSubmit={(e) => {
          e.preventDefault()
          add()
        }}
      >
        <input
          ref={input}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Add a to-do…"
          aria-label="New to-do"
          enterKeyHint="done"
          className="min-w-0 flex-1 bg-transparent py-1.5 text-[16px] outline-none placeholder:text-muted-foreground"
        />
        {text.trim() && (
          <Button type="submit" size="icon-sm" aria-label="Add">
            <Plus />
          </Button>
        )}
      </form>
      </div>
      {pending.length > 0 && (
        <ul className="mx-3 mt-2 divide-y rounded-xl border border-dashed bg-card">
          {pending.map((p) => (
            <li key={p.id} className="flex items-start gap-3 px-3 py-2.5 text-muted-foreground">
              <span className="mt-0.5 size-5 shrink-0 rounded-full border-2 border-muted-foreground/30" />
              <span className="min-w-0 flex-1">
                {p.kind === 'todo-add' && p.text}
                {p.failed && <span className="block text-xs text-destructive">Not added: {p.failed}</span>}
              </span>
              {p.failed && (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  className="-my-1"
                  aria-label="Try again"
                  onClick={() => p.id !== undefined && void retry(p.id)}
                >
                  <RotateCw />
                </Button>
              )}
              {(offline || p.failed) && (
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

function Row({ item, showSource, ticked: waiting, onTick }: { item: TodoItem; showSource: boolean; ticked: boolean; onTick: () => void }) {
  // Ticked at once; the list catches up when the note is saved. Refused (the line changed since):
  // unticked again, the error toast saying why.
  const [clicked, setClicked] = useState(false)
  const [editing, setEditing] = useState(false)
  const onFailed = useCallback(
    (op: Op) => op.kind === 'todo-done' && op.noteId === item.noteId && op.raw === item.raw && setClicked(false),
    [item.noteId, item.raw],
  )
  useOutboxEvents(undefined, onFailed)
  const ticked = clicked || waiting
  const server = useServerTodo({ noteId: item.noteId, line: item.line, raw: item.raw }, item.done)
  const menuOf = useTodoMenu()
  const done = () => {
    setClicked(true)
    onTick()
  }
  const row = (ref?: React.RefObject<HTMLLIElement | null>, menuOpen = false) => (
    <li ref={ref} data-menu={menuOpen ? '' : undefined} className={cn(heldRow, 'flex items-start gap-3 px-3 py-2.5 first:rounded-t-xl last:rounded-b-xl')}>
      <button
        type="button"
        aria-label="Done"
        disabled={ticked}
        onClick={done}
        className={cn(
          'mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border-2 border-muted-foreground/50 transition-colors hover:border-primary',
          ticked && 'border-primary bg-primary text-primary-foreground',
        )}
      >
        {ticked && <span className="text-[11px] leading-none">✓</span>}
      </button>
      {/* A tap on its words (not a link in them) opens its editor. */}
      <div
        role="button"
        tabIndex={0}
        className="min-w-0 flex-1 cursor-pointer"
        onClick={(e) => {
          if ((e.target as Element).closest('a')) return
          setEditing(true)
        }}
        onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && setEditing(true)}
      >
        <div className={cn('md', ticked && 'text-muted-foreground line-through')} dangerouslySetInnerHTML={{ __html: item.html }} />
        <TodoChips item={item} showSource={showSource} />
      </div>
      {item.fields && (
        <TodoSheet
          open={editing}
          onClose={() => setEditing(false)}
          fields={item.fields}
          done={item.done}
          source={item.source ? { label: item.source, href: `/notes/${noteSlug(item.noteId)}` } : undefined}
          {...server}
        />
      )}
    </li>
  )
  // Ticked: on its way out.
  if (ticked || !item.fields) return row()
  return (
    <RowMenu<HTMLLIElement> model={menuOf({ item: { ref: item, fields: item.fields, done: false }, onTick: done, onEdit: () => setEditing(true) })}>{row}</RowMenu>
  )
}

/** Its day and time, and its own notification, as small chips under its words: overdue ones in red. */
function TodoChips({ item, showSource }: { item: TodoItem; showSource: boolean }) {
  const f = item.fields
  if (!f?.day) return null
  const today = ymd(new Date())
  const late = !item.done && daysBetween(today, f.day) < 0
  return (
    <div className="mt-1 flex flex-wrap gap-1.5 text-xs">
      <span
        className={cn(
          'rounded-full px-2 py-0.5 tabular-nums',
          late ? 'bg-destructive/10 text-destructive' : f.day === today ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground',
        )}
      >
        📅 {whenLabel(f, today)}
      </span>
      {f.repeat && <span className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">🔁 {f.repeat}</span>}
      {f.start !== null && f.remind !== null && <span className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">{remindChip(f.remind)}</span>}
      {showSource && item.source && (
        <NoteListLink id={item.noteId} className="py-0.5 text-muted-foreground hover:underline">
          {item.source}
        </NoteListLink>
      )}
    </div>
  )
}
