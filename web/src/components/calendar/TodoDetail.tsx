// A to-do opened on the calendar, or beside a page (components/TodoSide.tsx): first what it is (when, its notification, its note), its editor a tap away.
import { Bell, BellOff, CalendarDays, ChevronRight, Loader2, Pencil, Trash2 } from 'lucide-react'
import { NoteSign } from '#/components/NoteSign'
import { useState } from 'react'
import { TodoEditor, useDefaultRemind, useServerTodo } from '#/components/TodoEditor'
import { Button } from '#/components/ui/button'
import type { CalItem } from '#/functions/calendar'
import { useInstantDone } from '#/hooks/use-instant-done'
import { haptic } from '#/lib/haptics'
import { plainLinks } from '#/lib/note-links'
import { hhmm, remindLabel } from '#/lib/todo-fields'
import { cn } from '#/lib/utils'
import { longDay } from '#/lib/dates'

export function TodoDetail({ item, onShowDay, onGone, onLine }: {
  item: CalItem
  onShowDay?: (day: string) => void
  onGone: () => void
  /** Ticked or unticked, it's on another line now: a repeating one's next goes in above it. */
  onLine?: (line: number) => void
}) {
  const server = useServerTodo(item.ref ?? null, !!item.done, {
    // Moved to another day: the calendar goes there, so it stays in sight.
    onSaved: (f) => f.day && f.day !== item.day && onShowDay?.(f.day),
    onDeleted: onGone,
    onLine,
  })
  // First what it is; its editor a tap away.
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const fallback = useDefaultRemind()
  const [done, instant] = useInstantDone(!!item.done)
  const f = item.fields
  if (!f) return null
  const source = item.href && item.sub ? { label: item.sub, href: item.href } : undefined
  if (editing) return <TodoEditor key={item.ref?.raw} fields={f} done={!!item.done} noteDay={item.noteDay} source={source} {...server} onDone={() => setEditing(false)} />

  const time = f.start === null ? 'All day' : `${hhmm(f.start)}${f.end !== null ? `–${hhmm(Math.min(f.end, 24 * 60 - 1))}` : ''}`
  const remind = f.remind ?? fallback
  const remindText =
    remind === 'off'
      ? 'No notification'
      : `${remind === 0 ? 'At the start' : `${remindLabel(remind)} before`}${f.remind === null ? ' · default' : ''}`
  const remove = async () => {
    setBusy(true)
    await server.onDelete()
    setBusy(false)
  }
  const row = 'flex w-full items-center gap-3 rounded-lg px-1 py-2 text-left text-[15px] hover:bg-accent'

  return (
    <div className="space-y-3">
      <div className="flex items-start gap-3">
        <button
          type="button"
          onClick={() => {
            haptic()
            void instant(!done, server.onToggleDone)
          }}
          aria-label={done ? 'Mark as not done' : 'Mark as done'}
          className={cn(
            'mt-0.5 grid size-6 shrink-0 place-items-center rounded-full border-2 border-muted-foreground/50 text-xs transition-colors hover:border-primary',
            done && server.status !== 'cancelled' && 'border-primary bg-primary text-primary-foreground',
            !done && server.status === 'doing' && 'todo-doing',
            done && server.status === 'cancelled' && 'todo-cancelled',
          )}
        >
          {done && server.status !== 'cancelled' ? '✓' : ''}
        </button>
        <button
          type="button"
          onClick={() => setEditing(true)}
          className={cn('min-w-0 flex-1 text-left text-lg leading-snug font-semibold', done && 'text-muted-foreground line-through')}
        >
          {plainLinks(f.text)}
        </button>
      </div>

      <div className="-mx-1">
        <button type="button" className={row} onClick={() => setEditing(true)}>
          <CalendarDays className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1">
            {f.day ? longDay(f.day, { year: true }) : 'No date'}
            {f.day && <span className="text-muted-foreground tabular-nums">, {time}</span>}
          </span>
        </button>
        {f.day && f.start !== null && (
          <button type="button" className={row} onClick={() => setEditing(true)}>
            {remind === 'off' ? (
              <BellOff className="size-4 shrink-0 text-muted-foreground" />
            ) : (
              <Bell className="size-4 shrink-0 text-muted-foreground" />
            )}
            <span className="min-w-0 flex-1">{remindText}</span>
          </button>
        )}
        {source && (
          <a href={source.href} className={cn('wikilink', row)}>
            <NoteSign id={item.ref?.noteId ?? ''} className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate">In {source.label}</span>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
          </a>
        )}
      </div>

      <div className="flex items-center gap-2 pt-1">
        <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={() => setEditing(true)}>
          <Pencil className="size-3.5" />
          Edit
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="gap-1.5 text-muted-foreground"
          disabled={busy}
          onClick={() => void remove()}
        >
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
          Delete
        </Button>
      </div>
    </div>
  )
}
