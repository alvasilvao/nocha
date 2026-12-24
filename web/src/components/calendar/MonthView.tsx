// The calendar’s month, and the day picked in it (routes/calendar.tsx).
import { Plus } from 'lucide-react'
import { useHold } from '#/components/calendar/gestures'
import { BLOCK, CHIP, DayList } from '#/components/calendar/items'
import { Button } from '#/components/ui/button'
import type { CalItem } from '#/functions/calendar'
import { addDays, DAY_NAMES, dayLabel, eventStyle, KINDS, monthOf, MONTHS, parseDay, WEEKDAYS } from '#/lib/calendar'
import { hm, weekOf, ymd } from '#/lib/dates'
import { cn } from '#/lib/utils'

export function MonthView({
  anchor,
  from,
  byDay,
  today,
  onPick,
  onOpenDay,
  onAdd,
}: {
  anchor: Date
  from: Date
  byDay: Map<string, CalItem[]>
  today: string
  onPick: (day: string) => void
  onOpenDay: (day: string) => void
  onAdd: (day: string) => void
}) {
  const month = monthOf(anchor)
  const selected = ymd(anchor)
  const hold = useHold()
  return (
    <div className="gap-6 px-3 pt-3 pb-[30vh] lg:grid lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-start">
      <section className="lg:sticky lg:top-[calc(var(--under-head,var(--pane-header))+0.75rem)]">
        {/* The weekdays stay in sight under the header as the month scrolls. */}
        <div className="sticky top-[var(--under-head,var(--pane-header))] z-10 -mx-3 grid grid-cols-[1.25rem_repeat(7,minmax(0,1fr))] bg-background px-3 pt-1 text-center text-[11px] font-medium text-muted-foreground">
          <div />
          {WEEKDAYS.map((w) => (
            <div key={w} className="pb-1">
              {w}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-[1.25rem_repeat(7,minmax(0,1fr))] gap-px overflow-hidden rounded-xl border bg-border">
          {Array.from({ length: 42 }, (_, i) => {
            const d = addDays(from, i)
            // Each week starts with its number.
            const week =
              i % 7 === 0 ? (
                <span key={`w${i}`} title="Week number" className="bg-muted/60 pt-3 text-center text-[10px] text-muted-foreground tabular-nums">
                  {weekOf(d)}
                </span>
              ) : null
            const key = ymd(d)
            const list = byDay.get(key) ?? []
            const kinds = new Set(list.map((x) => x.kind))
            const outside = monthOf(d) !== month
            const isSel = key === selected
            const isToday = key === today
            const named = list.filter((x) => x.kind !== 'post' && x.kind !== 'job' && x.kind !== 'note')
            return [
              week,
              <button
                key={key}
                data-day={key}
                type="button"
                onClick={() => (isSel ? onOpenDay(key) : onPick(key))}
                onDoubleClick={() => onOpenDay(key)}
                {...hold(() => onAdd(key))}
                aria-label={`${DAY_NAMES[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}${list.length ? `, ${list.length} things` : ''}`}
                aria-pressed={isSel}
                className={cn(
                  'flex min-h-14 flex-col items-center gap-1 bg-card px-0.5 pt-1.5 pb-1 transition-colors hover:bg-accent lg:min-h-24 lg:items-stretch lg:px-1',
                  outside && 'bg-card/60 text-muted-foreground/60',
                  isSel && 'bg-accent',
                )}
              >
                <span
                  className={cn(
                    'grid size-7 place-items-center rounded-full text-sm tabular-nums lg:self-start',
                    isToday && 'bg-primary font-bold text-primary-foreground',
                    isSel && !isToday && 'ring-2 ring-primary',
                  )}
                >
                  {d.getDate()}
                </span>
                {/* Phone: dots. Computer: the first few things by name. */}
                <span className="flex flex-wrap justify-center gap-0.5 lg:hidden">
                  {KINDS.filter((k) => kinds.has(k.kind)).map((k) => (
                    <span key={k.kind} className={cn('size-1.5 rounded-full', k.dot)} />
                  ))}
                </span>
                <span className="hidden min-w-0 flex-col gap-0.5 lg:flex">
                  {named.slice(0, 3).map((x, j) => (
                    <span key={j} className={cn('truncate rounded px-1 text-left text-[11px] leading-4', CHIP[x.kind] ?? BLOCK[x.kind])} style={eventStyle(x)}>
                      {x.time !== null && <span className="opacity-70">{hm(new Date(x.time))} </span>}
                      {x.title}
                    </span>
                  ))}
                  {named.length > 3 && <span className="px-1 text-left text-[10px] text-muted-foreground">+{named.length - 3}</span>}
                  {kinds.has('note') && named.length < 3 && <span className="mx-1 size-1.5 rounded-full bg-muted-foreground/50" />}
                </span>
              </button>,
            ]
          })}
        </div>
        <p className="px-1 pt-2 text-xs text-muted-foreground">Tap a day again to open it; hold it to add a to-do.</p>
      </section>

      <DayPane day={selected} items={byDay.get(selected) ?? []} today={today} onOpenDay={onOpenDay} onAdd={onAdd} />
    </div>
  )
}

/** The chosen day under the month (beside it on a computer), as a list. */
function DayPane({
  day,
  items,
  today,
  onOpenDay,
  onAdd,
}: {
  day: string
  items: CalItem[]
  today: string
  onOpenDay: (day: string) => void
  onAdd: (day: string) => void
}) {
  const d = parseDay(day)
  const rel = dayLabel(day, today)
  return (
    <section className="mt-6 space-y-3 lg:mt-0">
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => onOpenDay(day)} className="min-w-0 px-1 text-left text-lg font-bold hover:underline">
          {DAY_NAMES[d.getDay()]} {d.getDate()} {MONTHS[d.getMonth()]}
          {rel && <span className="ml-2 text-sm font-medium text-muted-foreground">{rel}</span>}
        </button>
        <Button variant="outline" size="sm" className="ml-auto gap-1" onClick={() => onAdd(day)}>
          <Plus className="size-3.5" />
          To-do
        </Button>
      </div>
      <DayList items={items} isToday={day === today} />
    </section>
  )
}
