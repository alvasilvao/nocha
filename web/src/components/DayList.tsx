import { dayLabel } from '#/lib/todo-fields'

/** Items, newest first, by their day. */
export function byDay<T extends { day: string }>(items: T[]) {
  const days: { day: string; items: T[] }[] = []
  for (const i of items) {
    if (days.at(-1)?.day !== i.day) days.push({ day: i.day, items: [] })
    days.at(-1)!.items.push(i)
  }
  return days
}

/** Rows by day, newest first, each day's name sticking under the header while its rows scroll by (Notifications). */
export function DayList<T extends { day: string }>({ items, today, row }: { items: T[]; today: string; row: (item: T) => React.ReactNode }) {
  return byDay(items).map((d) => (
    <section key={d.day}>
      <h2 className="sticky top-[var(--under-head,var(--pane-header))] z-10 bg-background px-4 pt-4 pb-1 text-xs font-semibold text-muted-foreground">
        {dayLabel(d.day, today)}
      </h2>
      <div className="divide-y">{d.items.map(row)}</div>
    </section>
  ))
}
