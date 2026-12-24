// The calendar’s agenda: the days one after the other (routes/calendar.{-$view}.{-$date}.tsx).
import { Plus } from 'lucide-react'
import { DayList } from '#/components/calendar/items'
import { Button } from '#/components/ui/button'
import type { CalItem } from '#/functions/calendar'
import { DAY_SHORT, MON, parseDay, weekSpan } from '#/lib/calendar'
import { weekOf } from '#/lib/dates'
import { cn } from '#/lib/utils'

export function AgendaView({
  days,
  byDay,
  today,
  onOpenDay,
  onAdd,
}: {
  days: string[]
  byDay: Map<string, CalItem[]>
  today: string
  onOpenDay: (day: string) => void
  onAdd: (day: string) => void
}) {
  const rows = days.map((day) => ({ day, items: byDay.get(day) ?? [] })).filter((r) => r.items.length > 0 || r.day === today)

  return (
    <div className="px-3 pt-2 pb-[30vh]">
      {rows.length === 0 && <p className="px-1 py-12 text-center text-sm text-muted-foreground">Nothing in these {days.length} days.</p>}
      {rows.map(({ day, items }, i) => {
        const d = parseDay(day)
        const isToday = day === today
        const week = weekOf(d)
        const newWeek = i === 0 || weekOf(parseDay(rows[i - 1].day)) !== week
        return (
          <div key={day} className="border-b last:border-b-0">
            {newWeek && (
              <div className="px-1 pt-3 text-[11px] font-medium text-muted-foreground">
                Week {week} · {weekSpan(d)}
              </div>
            )}
            <div className="flex gap-3 py-3">
              <button type="button" onClick={() => onOpenDay(day)} className="flex w-12 shrink-0 flex-col items-center self-start pt-0.5">
                <span className={cn('text-[11px] font-medium text-muted-foreground', isToday && 'text-primary')}>{DAY_SHORT[d.getDay()]}</span>
                <span className={cn('grid size-9 place-items-center rounded-full text-xl tabular-nums', isToday && 'bg-primary font-bold text-primary-foreground')}>
                  {d.getDate()}
                </span>
                {d.getDate() === 1 || day === days[0] ? <span className="text-[10px] text-muted-foreground">{MON[d.getMonth()]}</span> : null}
              </button>
              <div className="min-w-0 flex-1">
                <DayList items={items} isToday={isToday} compactRuns />
              </div>
              <Button variant="ghost" size="icon-sm" className="shrink-0 text-muted-foreground" aria-label="Add a to-do on this day" onClick={() => onAdd(day)}>
                <Plus />
              </Button>
            </div>
          </div>
        )
      })}
    </div>
  )
}
