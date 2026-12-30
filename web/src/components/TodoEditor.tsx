// One to-do's editor, the same on the To-do page, on Calendar and in a note: its words, then one line
// each: its day (by name and date, which opens the calendar), then dropdowns for its time
// (all day, or a half-hour start and an end, its length under "Time") and its notification. Whatever it changes is written into the to-do's line, after its
// words (lib/todo-fields.ts). Where it's saved is up to who opens it: a note's own server function
// (useServerTodo) or the note open in the editor (NoteEditor). TodoSheet puts it in a sheet.
import { getRouteApi, useRouter } from '@tanstack/react-router'
import { Bell, CalendarDays, CircleDot, Clock, Loader2, Repeat, Trash2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useInstantDone } from '#/hooks/use-instant-done'
import { useTouch } from '#/hooks/use-touch'
import { Button } from '#/components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '#/components/ui/toggle-group'
import { DatePopover } from '#/components/ui/date-time'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '#/components/ui/dialog'
import { Select } from '#/components/ui/select'
import { deleteTodoLine, tickTodo } from '#/components/todo-changes'
import type { TodoRef } from '#/components/todo-changes'
import { editTodo } from '#/functions/todos'
import { readPrefs } from '#/lib/calendar'
import { longDay, ymd } from '#/lib/dates'
import { errorText } from '#/lib/errors'
import { haptic } from '#/lib/haptics'
import { titlePasted } from '#/lib/paste-link'
import { DEFAULT_SETTINGS, todoRemindOf } from '#/lib/settings'
import { REMIND_CHOICES, REPEAT_CHOICES, hhmm, lineStatus, remindLabel } from '#/lib/todo-fields'
import type { Remind, TodoFields, TodoStatus } from '#/lib/todo-fields'
import { cn } from '#/lib/utils'

const STEP = 30 // the start times offered, in minutes
const LENGTHS = [15, 30, 45, 60, 90, 120, 180, 240]

/** Done is its circle, over them. */
const STATUSES: { id: TodoStatus; label: string }[] = [
  { id: 'open', label: 'To do' },
  { id: 'doing', label: 'In progress' },
  { id: 'cancelled', label: 'Cancelled' },
]

const lengthLabel = (n: number) => (n < 60 ? `${n} min` : `${n / 60} h`)

const rootApi = getRouteApi('__root__')

/** The lead time from Settings, for "Default · 10 min". */
export function useDefaultRemind() {
  const s = rootApi.useLoaderData({ select: (d) => d.settings }) ?? DEFAULT_SETTINGS
  return todoRemindOf(s)
}

export type TodoEditorProps = {
  fields: TodoFields
  done: boolean
  /** How it is, as its box says ([/] in progress, [-] cancelled). */
  status: TodoStatus
  /** Where it lives ("Tue 15 Dec note") and a link there. */
  source?: { label: string; href: string }
  /** The day of the daily note it's in: the one it's for without a day of its own. */
  noteDay?: string
  /** Saves; resolves to whether it worked (the editor stays open when it didn't). */
  onSave: (f: TodoFields, status?: TodoStatus) => Promise<boolean>
  onToggleDone: () => unknown
  onDelete: () => Promise<boolean>
  /** After a save or a delete that worked. */
  onDone?: () => void
  autoFocus?: boolean
}

/** One detail on a line: its icon and name on the left (a note under the name), its dropdowns on the right. */
function Row({ icon, title, note, children }: { icon: React.ReactNode; title: string; note?: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-12 items-center gap-3 border-b py-1.5 last:border-b-0">
      <span className="text-muted-foreground">{icon}</span>
      <span className="flex flex-col">
        <span className="text-sm">{title}</span>
        {note && <span className="text-xs text-muted-foreground tabular-nums">{note}</span>}
      </span>
      <div className="-mr-1.5 ml-auto flex min-w-0 items-center gap-0.5">{children}</div>
    </div>
  )
}

/** The day, by name and date; tapping it opens the calendar: the phone's own, or Nocha's with a mouse. */
export function DayButton({ value, noteDay, words: said, icon, onChange }: { value: string; noteDay?: string; /** In place of its name and date. */ words?: string; icon?: React.ReactNode; onChange: (day: string) => void }) {
  const touch = useTouch()
  const shownDay = value || noteDay
  const words = said ?? (shownDay ? longDay(shownDay, { year: true }) : 'No date')
  const look = cn(
    'relative flex h-8 min-w-0 cursor-pointer items-center overflow-hidden rounded-md px-2.5 text-sm font-medium tabular-nums outline-none',
    'transition-colors hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50',
    !value && 'font-normal text-muted-foreground',
  )
  const shown = (
    <>
      {icon}
      <span className="truncate">{words}</span>
    </>
  )
  if (!touch)
    return (
      <DatePopover value={value} onChange={onChange}>
        <button type="button" aria-label={`Day: ${words}`} className={look}>
          {shown}
        </button>
      </DatePopover>
    )
  // A real date field over the words: tapping them opens the phone's calendar.
  return (
    <span className={look}>
      {shown}
      <input type="date" aria-label="Day" value={value} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 opacity-0" />
    </span>
  )
}

export function TodoEditor({ fields, done: saved, status: was, source, noteDay, onSave, onToggleDone, onDelete, onDone, autoFocus }: TodoEditorProps) {
  const [done, instant] = useInstantDone(saved)
  const fallback = useDefaultRemind()
  const [text, setText] = useState(fields.text)
  const [day, setDay] = useState(fields.day)
  const [start, setStart] = useState(fields.start)
  const [end, setEnd] = useState(fields.end)
  const [remind, setRemind] = useState<Remind>(fields.remind)
  const [repeat, setRepeat] = useState(fields.repeat ?? null)
  // One ticked while it's open here says so itself: only what's picked is kept.
  const [picked, setPicked] = useState<TodoStatus | null>(null)
  const status = picked ?? was
  const [busy, setBusy] = useState(false)
  const words = useRef<HTMLTextAreaElement>(null)

  // The words box grows with them.
  useEffect(() => {
    const el = words.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [text])
  useEffect(() => {
    if (autoFocus) words.current?.focus()
  }, [autoFocus])

  const next: TodoFields = {
    text: text.replace(/\s+/g, ' ').trim(),
    day,
    start: day ? start : null,
    end: day && start !== null ? end : null,
    remind: day && start !== null ? remind : fields.remind,
    doneOn: fields.doneOn,
    cancelledOn: fields.cancelledOn,
    repeat,
  }
  const changed =
    status !== was || next.text !== fields.text || next.day !== fields.day || next.start !== fields.start || next.end !== fields.end || next.remind !== fields.remind || repeat !== (fields.repeat ?? null)
  const badTimes = next.start !== null && next.end !== null && next.end <= next.start

  const length = start !== null && end !== null ? end - start : null
  // Every half hour, and its own start or length when it's off that grid.
  const starts = useMemo(() => {
    const all = Array.from({ length: (24 * 60) / STEP }, (_, i) => i * STEP)
    return start !== null && !all.includes(start) ? [...all, start].sort((x, y) => x - y) : all
  }, [start])
  const lengths = useMemo(() => {
    const all = start === null ? LENGTHS : LENGTHS.filter((n) => start + n <= 24 * 60)
    return length !== null && length > 0 && !all.includes(length) ? [...all, length].sort((x, y) => x - y) : all
  }, [start, length])

  // Without a day there's no time either: it's written with the day.
  const pickDay = (d: string | null) => {
    setDay(d)
    if (!d) {
      setStart(null)
      setEnd(null)
    }
  }
  const pickStart = (min: number) => {
    // A time needs a day in its line: the one it's for already (its daily note's), or today.
    if (!day) setDay(noteDay ?? ymd(new Date()))
    setStart(min)
    // A new time gets the length new to-dos have on Calendar; one that moves keeps its own, or no end.
    const takes = start === null ? readPrefs().length : length
    setEnd(takes !== null ? Math.min(min + takes, 24 * 60) : null)
  }

  const save = async () => {
    if (!next.text || busy || badTimes) return
    if (!changed) return onDone?.()
    setBusy(true)
    const ok = await onSave(next, status === was ? undefined : status)
    setBusy(false)
    if (ok) onDone?.()
  }
  const remove = async () => {
    setBusy(true)
    const ok = await onDelete()
    setBusy(false)
    if (ok) onDone?.()
  }

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <div className="flex items-start gap-3">
        <button
          type="button"
          onClick={() => {
            haptic()
            void instant(!done, onToggleDone)
          }}
          aria-label={done ? 'Mark as not done' : 'Mark as done'}
          className={cn(
            'mt-1 grid size-6 shrink-0 place-items-center rounded-full border-2 border-muted-foreground/50 text-xs transition-colors hover:border-primary',
            done && was !== 'cancelled' && 'border-primary bg-primary text-primary-foreground',
            !done && was === 'doing' && 'todo-doing',
            done && was === 'cancelled' && 'todo-cancelled',
          )}
        >
          {done && was !== 'cancelled' ? '✓' : ''}
        </button>
        <textarea
          ref={words}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => void titlePasted(e, setText)}
          onKeyDown={(e) => {
            // One line, as in the note: Enter saves.
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              void save()
            }
          }}
          aria-label="What it says"
          placeholder="What to do"
          rows={1}
          enterKeyHint="done"
          className={cn(
            'min-w-0 flex-1 resize-none overflow-hidden bg-transparent text-lg leading-snug font-semibold outline-none placeholder:text-muted-foreground',
            done && 'text-muted-foreground line-through',
          )}
        />
      </div>

      <div className="rounded-xl border px-3">
        <Row icon={<CalendarDays className="size-4" />} title="Day">
          <DayButton value={day ?? ''} noteDay={noteDay} onChange={(v) => pickDay(v || null)} />
          {day && (
            <button
              type="button"
              onClick={() => pickDay(null)}
              aria-label={noteDay ? 'Its note’s day' : 'No date'}
              title={noteDay ? 'Its note’s day' : 'No date'}
              className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent"
            >
              <X className="size-4" />
            </button>
          )}
        </Row>

        <Row icon={<Clock className="size-4" />} title="Time" note={length !== null && length > 0 ? lengthLabel(length) : undefined}>
          <Select
            label="Starts"
            value={start === null ? '' : String(start)}
            onChange={(v) => (v ? pickStart(Number(v)) : setStart(null))}
            muted={start === null}
            options={[{ value: '', label: 'All day' }, ...starts.map((m) => ({ value: String(m), label: hhmm(m) }))]}
          />
          {start !== null && (
            <>
              <span className="text-sm text-muted-foreground" aria-hidden>
                –
              </span>
              <Select
                label="Ends"
                value={length === null ? '' : String(length)}
                onChange={(v) => setEnd(v ? Math.min(start + Number(v), 24 * 60) : null)}
                muted={length === null}
                options={[
                  { value: '', label: 'No end' },
                  ...lengths.map((n) => ({ value: String(n), label: hhmm(Math.min(start + n, 24 * 60)), hint: lengthLabel(n) })),
                ]}
              />
            </>
          )}
        </Row>

        {day && start !== null && (
          <Row icon={<Bell className="size-4" />} title="Notify me">
            <Select
              label="Notify me"
              value={remind === null ? '' : String(remind)}
              onChange={(v) => setRemind(v === '' ? null : v === 'off' ? 'off' : Number(v))}
              options={[
                { value: '', label: `Default · ${fallback === 'off' ? 'off' : remindLabel(fallback).toLowerCase()}` },
                ...(typeof remind === 'number' && !(REMIND_CHOICES as readonly number[]).includes(remind)
                  ? [{ value: String(remind), label: remindLabel(remind) }]
                  : []),
                ...REMIND_CHOICES.map((r) => ({ value: String(r), label: r === 0 ? 'At start' : `${remindLabel(r)} before` })),
                { value: 'off', label: 'None' },
              ]}
            />
          </Row>
        )}

        <Row icon={<Repeat className="size-4" />} title="Repeat">
          <Select
            label="Repeat"
            value={repeat ?? ''}
            onChange={(v) => {
              setRepeat(v || null)
              // It needs a day to come round from: today's, unless it has one.
              if (v && !day) setDay(ymd(new Date()))
            }}
            muted={!repeat}
            options={[
              { value: '', label: 'Never' },
              ...(repeat && !(REPEAT_CHOICES as readonly string[]).includes(repeat) ? [{ value: repeat, label: repeat }] : []),
              ...REPEAT_CHOICES.map((r) => ({ value: r, label: r[0].toUpperCase() + r.slice(1) })),
            ]}
          />
        </Row>

        {was !== 'done' && !(done && was !== 'cancelled') && (
          <Row icon={<CircleDot className="size-4" />} title="Status">
            <ToggleGroup type="single" size="sm" value={status} onValueChange={(v) => v && setPicked(v as TodoStatus)} aria-label="Status">
              {STATUSES.map((s) => (
                <ToggleGroupItem key={s.id} value={s.id} className="px-2 text-xs sm:text-sm">
                  {s.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </Row>
        )}
      </div>
      {badTimes && <p className="text-xs text-destructive">It has to end after it starts.</p>}
      {(day || noteDay) && start === null && <p className="text-xs text-muted-foreground">All-day to-dos don’t notify. Give it a time to get one.</p>}

      <div className="flex items-center gap-2 border-t pt-3">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="gap-1 text-muted-foreground"
          disabled={busy}
          onClick={() => void remove()}
        >
          <Trash2 className="size-3.5" />
          Delete
        </Button>
        {source && (
          // Opens as any link to a note (hooks/use-open-note.ts); the sheet makes way for it.
          <a
            href={source.href}
            onClick={(e) => !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) && onDone?.()}
            className="wikilink min-w-0 truncate text-xs text-muted-foreground hover:text-foreground hover:underline"
          >
            In {source.label}
          </a>
        )}
        <Button type="submit" size="sm" className="ml-auto" disabled={!next.text || busy || badTimes}>
          {busy && <Loader2 className="size-3.5 animate-spin" />}
          {changed ? 'Save' : 'Done'}
        </Button>
      </div>
    </form>
  )
}

/** The editor in a sheet: from the bottom on a phone, in the middle on a wider screen. */
export function TodoSheet({ open, onClose, ...props }: TodoEditorProps & { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent variant="sheet" showCloseButton={false} onOpenAutoFocus={(e) => e.preventDefault()} className="gap-0 p-4 md:max-w-md">
        <DialogTitle className="sr-only">To-do</DialogTitle>
        <DialogDescription className="sr-only">Change its words, day, time, notification, repeat or status</DialogDescription>
        {open && <TodoEditor {...props} onDone={onClose} />}
      </DialogContent>
    </Dialog>
  )
}

/** Saving, ticking and deleting a to-do in its note through the server, then reloading the page's data. */
export function useServerTodo(ref: TodoRef | null, done: boolean, opts?: { onSaved?: (f: TodoFields) => void; onDeleted?: () => void; onLine?: (line: number) => void }) {
  const router = useRouter()
  return {
    status: ref ? lineStatus(ref.raw) : ('open' as const),
    onSave: async (f: TodoFields, status?: TodoStatus) => {
      if (!ref) return false
      const r = await editTodo({ data: { ...ref, text: f.text, day: f.day, start: f.start, end: f.end, remind: f.remind, repeat: f.repeat, status } }).catch((e: unknown) => {
        toast.error(errorText(e))
        return null
      })
      if (!r) return false
      opts?.onSaved?.(f)
      await router.invalidate()
      toast('Saved in its note', { icon: '✅' })
      return true
    },
    onToggleDone: async () => {
      if (!ref) return
      await tickTodo(router, ref, !done, { onLine: opts?.onLine })
    },
    onDelete: async () => {
      if (!ref) return false
      return deleteTodoLine(router, ref, opts?.onDeleted)
    },
  }
}
