// The calendar’s day, 3 days, 4 days and week: the hours down the side (routes/calendar.{-$view}.{-$date}.tsx).
import { useLayoutEffect, useRef } from 'react'
import { AgentIcon } from '#/components/AgentIcon'
import { useGridGestures, useHold } from '#/components/calendar/gestures'
import type { Draft } from '#/components/calendar/gestures'
import { BLOCK, ItemChip, TodoTick, useNow } from '#/components/calendar/items'
import type { CalItem } from '#/functions/calendar'
import { eventStyle, hhmm, HOUR_PX, keyOf, SLOT_MIN } from '#/lib/calendar'
import { DAY_SHORT, hm, pad, parseDay, weekOf } from '#/lib/dates'
import { cn } from '#/lib/utils'

/** A block this tall or more (35 min) has a bottom edge to stretch; a shorter one only moves. */
const RESIZE_MIN_PX = (35 / 60) * HOUR_PX

type Placed = { item: CalItem; top: number; height: number; col: number; cols: number }

/** Side by side where they overlap, as Google does: each cluster of overlapping things splits the width. */
function placeTimed(items: CalItem[]): Placed[] {
  const out: Placed[] = []
  const sorted = items.filter((x) => x.time !== null).sort((a, b) => a.time! - b.time!)
  let cluster: Placed[] = []
  let colEnds: number[] = []
  let clusterEnd = -1
  const flush = () => {
    const cols = colEnds.length
    for (const p of cluster) out.push({ ...p, cols })
    cluster = []
    colEnds = []
  }
  // In whole minutes, so one thing ending as the next starts (05:00, 05:20) doesn't count as overlapping.
  for (const item of sorted) {
    const d = new Date(item.time!)
    const start = d.getHours() * 60 + d.getMinutes()
    const end = item.end ? start + Math.max(SLOT_MIN, Math.round((item.end - item.time!) / 60_000)) : start + SLOT_MIN
    if (cluster.length && start >= clusterEnd) flush()
    let col = colEnds.findIndex((e) => e <= start)
    if (col < 0) col = colEnds.length
    colEnds[col] = end
    clusterEnd = cluster.length ? Math.max(clusterEnd, end) : end
    cluster.push({ item, top: (start / 60) * HOUR_PX, height: ((end - start) / 60) * HOUR_PX, col, cols: 0 })
  }
  flush()
  return out
}

/**
 * Day, 3 days, 4 days, week. `days` are three periods (before, this, after) of `perPeriod` days, as
 * one strip, the one on screen in the middle: a swipe slides the strip (usePeriodGestures), the
 * hours staying where they are, and the days either side come in as they are.
 */
export function TimeGrid({
  days,
  perPeriod,
  byDay,
  today,
  single,
  focus,
  showsToday,
  onOpenDay,
  onAdd,
  pending,
  length,
  onMove,
}: {
  days: string[]
  perPeriod: number
  byDay: Map<string, CalItem[]>
  today: string
  single: boolean
  /** Changes with the view, the period and the tab tapped again: the hours go back to now then, when today is on screen. */
  focus: string
  showsToday: boolean
  onOpenDay: (day: string) => void
  onAdd: (draft: Draft) => void
  pending: Draft | null
  length: number
  onMove: (item: CalItem, to: Draft) => Promise<unknown>
}) {
  const root = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const movable = new Map<string, CalItem>()
  for (const day of days) for (const it of byDay.get(day) ?? []) if (it.kind === 'todo' && it.ref) movable.set(keyOf(it), it)
  const dragging = useGridGestures(root, {
    length,
    itemAt: (k) => movable.get(k),
    hoursTop: () => scroller.current?.getBoundingClientRect().top ?? 0,
    onNew: onAdd,
    onMove,
  })
  // The block being made: while pressing, then while the box asks what it is.
  const draft = dragging ?? (pending?.start != null ? pending : null)
  const hold = useHold()
  const now = useNow()
  // With today on screen, the hours show now an hour from the top, whatever the time; other days open
  // at 07:00, and going on to other days keeps the hours where they were.
  const opened = useRef(false)
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    if (showsToday) {
      const d = new Date()
      el.scrollTo({ top: Math.max(0, ((d.getHours() * 60 + d.getMinutes() - 60) / 60) * HOUR_PX) })
    } else if (!opened.current) el.scrollTo({ top: 7 * HOUR_PX })
    opened.current = true
  }, [focus, showsToday])

  const ALL_DAY_MAX = single ? 99 : 3
  const nowTop = ((new Date(now).getHours() * 60 + new Date(now).getMinutes()) / 60) * HOUR_PX
  // The strip: three periods wide, the middle one on screen.
  const strip: React.CSSProperties = {
    width: `${(days.length / perPeriod) * 100}%`,
    gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))`,
    transform: `translateX(${(-100 * perPeriod) / days.length}%)`,
  }

  return (
    // Phone: above the tab bar. Computer: the pane's height (100cqh: #pane, __root.tsx), less its
    // header, so the pane itself never scrolls and the day headings stay under the header.
    <div
      ref={root}
      className="flex h-[calc(100dvh-var(--pane-header)-env(safe-area-inset-top)-env(safe-area-inset-bottom)-var(--tab-bar))] flex-col md:h-[calc(100cqh-var(--pane-header))]"
    >
      {/* Day headings */}
      <div className="flex">
        {/* The week of the first day on screen. */}
        <div className="flex w-12 shrink-0 items-end justify-center pb-2 text-[10px] font-medium text-muted-foreground tabular-nums" title="Week number">
          W{weekOf(parseDay(days[perPeriod]))}
        </div>
        <div className="min-w-0 flex-1 overflow-clip">
          <div data-strip className="grid" style={strip}>
            {days.map((day) => {
              const d = parseDay(day)
              const isToday = day === today
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => onOpenDay(day)}
                  className="flex flex-col items-center gap-0.5 border-l py-1.5 hover:bg-accent"
                >
                  <span className={cn('text-[11px] font-medium text-muted-foreground', isToday && 'text-primary')}>{DAY_SHORT[d.getDay()]}</span>
                  <span
                    className={cn(
                      'grid size-8 place-items-center rounded-full text-lg tabular-nums',
                      isToday && 'bg-primary font-bold text-primary-foreground',
                    )}
                  >
                    {d.getDate()}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      </div>
      {/* The all-day strip */}
      <div className="flex border-b">
        <div className="w-12 shrink-0 self-center pr-1 text-right text-[10px] text-muted-foreground">all day</div>
        <div className="min-w-0 flex-1 overflow-clip">
          <div data-strip className="grid" style={strip}>
            {days.map((day) => {
              const all = (byDay.get(day) ?? []).filter((x) => x.time === null)
              return (
                <div
                  key={day}
                  className={cn('flex min-w-0 flex-col gap-0.5 border-l p-0.5 pb-1', draft?.allDay && draft.day === day && 'bg-emerald-500/10')}
                  {...hold(() => onAdd({ day }))}
                >
                  {all.slice(0, ALL_DAY_MAX).map((x, i) => (
                    <ItemChip key={i} item={x} lifted={!!draft?.moving && draft.moving === keyOf(x)} />
                  ))}
                  {/* A to-do being dragged here from the hours (or along the strip). */}
                  {draft?.allDay && draft.day === day && (
                    <div className="pointer-events-none truncate rounded border-2 border-emerald-600 bg-emerald-500/30 px-1 text-[11px] leading-4 font-medium shadow-md">
                      {draft.title}
                    </div>
                  )}
                  {all.length > ALL_DAY_MAX && (
                    <button type="button" onClick={() => onOpenDay(day)} className="px-1 text-left text-[11px] text-muted-foreground hover:underline">
                      +{all.length - ALL_DAY_MAX} more
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {/* Hours */}
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex select-none" style={{ height: 24 * HOUR_PX }}>
          <div className="relative w-12 shrink-0">
            {Array.from({ length: 23 }, (_, h) => (
              <span key={h} className="absolute right-1.5 -translate-y-1/2 text-[10px] text-muted-foreground tabular-nums" style={{ top: (h + 1) * HOUR_PX }}>
                {pad(h + 1)}:00
              </span>
            ))}
          </div>
          <div className="relative min-w-0 flex-1 overflow-clip">
            <div data-strip className="relative grid h-full" style={strip}>
              {days.map((day) => (
                <div key={day} data-day={day} className="relative border-l [-webkit-touch-callout:none]">
                  {Array.from({ length: 23 }, (_, h) => (
                    <span key={h} className="absolute inset-x-0 border-t border-border/60" style={{ top: (h + 1) * HOUR_PX }} />
                  ))}
                  {placeTimed(byDay.get(day) ?? []).map((p, i) => (
                    <TimedBlock key={i} p={p} lifted={!!draft?.moving && draft.moving === keyOf(p.item)} />
                  ))}
                  {draft?.day === day && draft.start != null && (
                    <div
                      className="pointer-events-none absolute inset-x-0.5 z-20 rounded-md border-2 border-emerald-600 bg-emerald-500/30 px-1 text-[11px] font-medium shadow-md"
                      style={{ top: (draft.start / 60) * HOUR_PX, height: (((draft.end ?? draft.start + length) - draft.start) / 60) * HOUR_PX }}
                    >
                      {hhmm(draft.start)}–{hhmm(draft.end ?? draft.start + length)}
                      {draft.title && <span className="block truncate font-normal">{draft.title}</span>}
                    </div>
                  )}
                  {day === today && (
                    <div className="pointer-events-none absolute inset-x-0 z-10 flex items-center" style={{ top: nowTop }}>
                      <span className="-ml-1 size-2.5 rounded-full bg-destructive" />
                      <span className="h-0.5 flex-1 bg-destructive" />
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function TimedBlock({ p, lifted }: { p: Placed; lifted: boolean }) {
  const { item } = p
  const w = 100 / p.cols
  return (
    <a
      href={item.href}
      data-nocha
      data-open={item.id}
      data-move={item.kind === 'todo' && item.ref ? keyOf(item) : undefined}
      draggable={false}
      title={`${item.time ? hm(new Date(item.time)) : ''} ${item.title}${item.sub ? ` · ${item.sub}` : ''}`}
      className={cn(
        'absolute flex gap-1 overflow-hidden rounded-md border-l-[3px] px-1 text-[11px] leading-tight hover:z-20 hover:brightness-95',
        p.height > 24 ? 'items-start pt-0.5' : 'items-center',
        BLOCK[item.kind],
        item.done && 'line-through opacity-60',
        lifted && 'opacity-25',
      )}
      style={{ ...eventStyle(item), top: p.top + 1, height: p.height - 2, left: `calc(${p.col * w}% + 1px)`, width: `calc(${w}% - 2px)` }}
    >
      {item.kind === 'todo' ? <TodoTick item={item} /> : <span className="shrink-0"><AgentIcon icon={item.icon} /></span>}
      {/* No time: its place on the grid says when. Room for more, the title wraps. */}
      <span className={cn('min-w-0', p.height > 36 ? 'break-words' : 'truncate')}>{item.title}</span>
      {/* Its bottom edge: drag (hold, on a phone) to change when it ends. Only on a block tall
          enough to have an edge apart from its middle: on a short one (a 15 or 20 min to-do) the
          edge would be most of it, and a hold to move it would stretch it instead. */}
      {item.kind === 'todo' && item.ref && p.height >= RESIZE_MIN_PX && (
        <span data-resize aria-hidden className="absolute inset-x-0 bottom-0 h-3 cursor-ns-resize" />
      )}
    </a>
  )
}
