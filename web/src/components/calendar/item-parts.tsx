// What the calendar's opened items share (components/CalendarItem.tsx): when it is, and the way to it.
import type { CalItem } from '#/functions/calendar'
import { timesOf } from '#/lib/calendar'
import { longDay } from '#/lib/dates'

export function When({ item }: { item: CalItem }) {
  return (
    <p className="text-sm text-muted-foreground">
      {longDay(item.day)}
      {item.time !== null && (
        <>
          {', '}
          <span className="tabular-nums">
            {timesOf(item).start}
            {item.end ? `–${timesOf(item).end}` : ''}
          </span>
        </>
      )}
    </p>
  )
}

export function OpenLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} data-nocha className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium hover:bg-accent">
      {children}
    </a>
  )
}
