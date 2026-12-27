// The calendar’s items as its views show them: a chip, a row, a to-do’s tick, a day’s list (routes/calendar.{-$view}.{-$date}.tsx).
import { useRouter } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { AgentIcon } from '#/components/AgentIcon'
import { heldRow } from '#/components/RowMenu'
import type { CalItem, CalKind } from '#/functions/calendar'
import { setTodoDone } from '#/functions/todos'
import { useInstantDone } from '#/hooks/use-instant-done'
import { DOT, eventStyle, keyOf } from '#/lib/calendar'
import { hm } from '#/lib/dates'
import { haptic } from '#/lib/haptics'
import { cn } from '#/lib/utils'

export const BLOCK: Partial<Record<CalKind, string>> = {
  todo: 'bg-emerald-500/20 border-emerald-500',
  reminder: 'bg-amber-500/25 border-amber-500 font-medium',
  post: 'bg-sky-500/15 border-sky-500',
  job: 'bg-transparent border-violet-500 border-dashed text-muted-foreground',
  event: 'bg-indigo-500/20 border-indigo-500',
}
export const CHIP: Partial<Record<CalKind, string>> = {
  note: 'bg-muted text-muted-foreground',
  todo: 'bg-emerald-500/20',
  event: 'bg-indigo-500/20',
}

/**
 * A to-do's circle: a tap ticks it (or unticks it) in its note, in place, without opening it or
 * starting a drag (the gestures leave [data-tick] alone). Undo in the toast.
 */
export function TodoTick({ item, className, big }: { item: CalItem; className?: string; big?: boolean }) {
  const router = useRouter()
  const [done, instant] = useInstantDone(!!item.done)
  const set = async (to: boolean, raw: string) => {
    const r = await setTodoDone({ data: { noteId: item.ref!.noteId, line: item.ref!.line, raw, done: to } }).catch(() => null)
    if (!r?.ok) toast.error(r?.error ?? "Couldn't change it")
    await router.invalidate()
    return r?.ok ? r : null
  }
  const tick = async (e: React.MouseEvent | React.KeyboardEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const ref = item.ref
    if (!ref) return
    haptic()
    const r = await instant(!done, () => set(!done, ref.raw))
    if (!r) return
    toast(done ? 'Not done' : 'Done', {
      icon: done ? '☐' : '✅',
      action: {
        label: 'Undo',
        onClick: () => {
          void instant(done, () => set(done, r.raw))
        },
      },
    })
  }
  const circle = (
    <span
      aria-hidden
      className={cn(
        'grid place-items-center rounded-full border-[1.5px] border-current',
        big ? 'size-[18px]' : 'size-3.5',
        done ? 'bg-current' : 'opacity-70',
      )}
    >
      {done && (
        <svg viewBox="0 0 12 12" className={cn('text-background', big ? 'size-3' : 'size-2.5')} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
          <path d="M2.5 6.2 5 8.5l4.5-5" />
        </svg>
      )}
    </span>
  )
  if (!item.ref) return <span className={cn('shrink-0', className)}>{circle}</span>
  return (
    <span
      role="checkbox"
      aria-checked={done}
      aria-label={done ? 'Mark as not done' : 'Mark as done'}
      tabIndex={0}
      data-tick
      onClick={tick}
      onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && tick(e)}
      onPointerDown={(e) => e.stopPropagation()}
      className={cn(
        // The hit area reaches past the circle, for a finger.
        '-m-1.5 shrink-0 cursor-pointer rounded-full p-1.5 hover:bg-black/10 dark:hover:bg-white/15',
        className,
      )}
    >
      {circle}
    </span>
  )
}

/** A thing without a time, as a chip: in the all-day strip and the month grid. */
export function ItemChip({ item, lifted }: { item: CalItem; lifted?: boolean }) {
  const body = (
    <>
      {item.kind === 'todo' && <TodoTick item={item} className={cn(item.done && 'opacity-60')} />}
      {item.kind === 'note' && <span className="shrink-0">🗒</span>}
      <span className={cn('min-w-0 truncate', item.done && 'line-through opacity-60')}>{item.title}</span>
    </>
  )
  const cls = cn('flex items-center gap-1 rounded px-1 text-[11px] leading-5 hover:brightness-95', CHIP[item.kind], lifted && 'opacity-25')
  return (
    <a
      href={item.href}
      data-nocha
      data-open={item.id}
      // In the week's all-day strip it can be dragged into the hours (useGridGestures).
      data-move={item.kind === 'todo' && item.ref ? keyOf(item) : undefined}
      draggable={false}
      title={item.title}
      className={cls}
      style={eventStyle(item)}
    >
      {body}
    </a>
  )
}

/** The time now, again each minute. */
export function useNow() {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(t)
  }, [])
  return now
}

export function DayList({ items, isToday, compactRuns = false }: { items: CalItem[]; isToday: boolean; compactRuns?: boolean }) {
  const now = useNow()
  const note = items.find((x) => x.kind === 'note')
  const allDay = items.filter((x) => (x.kind === 'todo' || x.kind === 'event') && x.time === null)
  const timed = items
    .filter((x) => x.kind === 'reminder' || x.kind === 'post' || ((x.kind === 'todo' || x.kind === 'event') && x.time !== null))
    .sort((a, b) => a.time! - b.time!)
  const runs = items.filter((x) => x.kind === 'job')

  if (!items.length)
    return isToday ? (
      <a href="/notes/today" data-nocha className="block rounded-lg px-1 py-1 text-sm text-muted-foreground hover:underline">
        Nothing yet · 🗒 start today's note
      </a>
    ) : (
      <p className="px-1 text-sm text-muted-foreground">Nothing in Nocha for this day.</p>
    )

  return (
    <div className="space-y-1">
      {note && (
        <a href={note.href} data-nocha data-open={note.id} data-held className={cn(heldRow, 'block rounded-lg px-2 py-1.5 hover:bg-accent')}>
          <span className="text-xs text-muted-foreground">🗒 Daily note{note.sub && ` · ${note.sub}`}</span>
          <span className="line-clamp-2 block text-sm">{note.title}</span>
        </a>
      )}
      {allDay.map((x, i) => (
        <Row key={`a${i}`} item={x} />
      ))}
      {/* Today: what's past is dimmed, and a red line (as the hours' one) where now falls among the times. */}
      {timed.map((x, i) => {
        const past = isToday && x.time! < now
        const line = isToday && !past && (i === 0 || timed[i - 1].time! < now)
        return (
          <div key={`t${i}`} className={cn(past && 'opacity-60')}>
            {line && <NowLine />}
            <Row item={x} />
          </div>
        )
      })}
      {isToday && (!timed.length || timed[timed.length - 1].time! < now) && <NowLine />}
      {runs.length > 0 &&
        (compactRuns ? (
          <p className="flex items-center gap-2 px-2 py-1 text-xs text-muted-foreground">
            <span className={cn('size-2 shrink-0 rounded-full', DOT.job)} />
            {runs.length} scheduled run{runs.length > 1 ? 's' : ''} · {runs.map((r) => r.icon).join(' ')}
          </p>
        ) : (
          runs.map((x, i) => <Row key={`j${i}`} item={x} />)
        ))}
    </div>
  )
}

function NowLine() {
  return (
    <div className="pointer-events-none flex items-center py-0.5" aria-label="Now">
      <span className="size-2.5 rounded-full bg-destructive" />
      <span className="h-0.5 flex-1 bg-destructive" />
    </div>
  )
}

function Row({ item }: { item: CalItem }) {
  const inner = (
    <>
      <span className="w-11 shrink-0 pt-0.5 text-xs text-muted-foreground tabular-nums">
        {item.time !== null ? hm(new Date(item.time)) : ''}
        {item.end ? <span className="block text-[10px]">{hm(new Date(item.end))}</span> : null}
      </span>
      {item.kind === 'todo' ? (
        <TodoTick item={item} big className="mt-px text-emerald-600 dark:text-emerald-400" />
      ) : (
        <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', DOT[item.kind])} style={item.color ? { backgroundColor: item.color } : undefined} />
      )}
      <span className="min-w-0 flex-1">
        {item.kind === 'todo' ? (
          <span className={cn('md block', item.done && 'text-muted-foreground line-through')} dangerouslySetInnerHTML={{ __html: item.html ?? '' }} />
        ) : (
          <span className={cn('block truncate', item.kind === 'reminder' && 'font-medium')}>
            {item.icon && item.kind !== 'reminder' && <span className="mr-1"><AgentIcon icon={item.icon} /></span>}
            {item.title}
          </span>
        )}
        {item.kind === 'todo' ? (
          // Not a link: a tap anywhere on the row opens the to-do (its note is a tap further).
          <span className="block truncate text-xs text-muted-foreground">{item.sub}</span>
        ) : (
          <span className="block truncate text-xs text-muted-foreground">
            {item.kind === 'reminder' ? `⏰ Reminder · ${item.sub}` : item.kind === 'job' ? 'Scheduled run' : item.sub}
          </span>
        )}
      </span>
    </>
  )
  // data-held: a finger held on it opens its menu (CalendarMenu.tsx); on the hours, a hold drags.
  const cls = heldRow + ' flex cursor-pointer items-start gap-2 rounded-lg px-2 py-1.5 transition-colors hover:bg-accent'
  // A to-do's text can hold links of its own: not inside another link.
  if (item.kind === 'todo')
    return (
      <div data-open={item.id} data-held className={cls}>
        {inner}
      </div>
    )
  return (
    <a href={item.href} data-nocha data-open={item.id} data-held className={cls}>
      {inner}
    </a>
  )
}
