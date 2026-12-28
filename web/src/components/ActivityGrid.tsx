// The Activity page's year: a square a day, a column a week, darker the more words. Arrow keys move between days, as
// the squares are; Tab goes in and out once. On a phone it scrolls sideways, starting at today.
import { Link } from '@tanstack/react-router'
import { useLayoutEffect, useMemo, useRef } from 'react'
import { SHADES, dayPlus, factsOf, shadeOf, weeksTo } from '#/lib/activity'
import type { DayCounts, Show } from '#/lib/activity'
import { longDay } from '#/lib/dates'
import { cn } from '#/lib/utils'

const COLOURS = [
  'bg-foreground/8',
  'bg-[color-mix(in_oklab,var(--primary)_30%,var(--background))]',
  'bg-[color-mix(in_oklab,var(--primary)_53%,var(--background))]',
  'bg-[color-mix(in_oklab,var(--primary)_76%,var(--background))]',
  'bg-primary',
]
const SQUARE = 'size-[18px] rounded-[4px] md:size-3 md:rounded-[3px]'
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MOVES: Record<string, number> = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 }

/** The month a week's column starts, or null: the first column with a day of it. Not one with no room before the next. */
export function monthsOver(weeks: string[][]) {
  const names = weeks.map((w, i) => (i === 0 || w[0].slice(0, 7) !== weeks[i - 1][0].slice(0, 7) ? MONTHS[Number(w[0].slice(5, 7)) - 1] : null))
  return names.map((n, i) => (n && (names[i + 1] || names[i + 2]) ? null : n))
}

export function ActivityGrid({ days, today, day, show }: { days: DayCounts[]; today: string; day: string; show: Show }) {
  const weeks = useMemo(() => weeksTo(today), [today])
  const months = useMemo(() => monthsOver(weeks), [weeks])
  const byDay = useMemo(() => new Map(days.map((d) => [d.day, d])), [days])
  const box = useRef<HTMLDivElement>(null)
  // The day shown in view: today is at the far end.
  useLayoutEffect(() => {
    const el = box.current
    const on = el?.querySelector<HTMLElement>('[data-on]')
    if (!el || !on) return
    const [l, r] = [on.offsetLeft, on.offsetLeft + on.offsetWidth]
    if (l < el.scrollLeft || r > el.scrollLeft + el.clientWidth) el.scrollLeft = r - el.clientWidth + 8
  }, [day])
  const onKeyDown = (e: React.KeyboardEvent) => {
    const from = (document.activeElement as HTMLElement | null)?.dataset.day
    if (!from || !(e.key in MOVES) || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
    e.preventDefault()
    box.current?.querySelector<HTMLElement>(`[data-day="${dayPlus(from, MOVES[e.key])}"]`)?.focus()
  }
  const inGrid = day >= weeks[0][0]
  return (
    <div>
      <div ref={box} onKeyDown={onKeyDown} role="group" aria-label="The last year, a square a day" className="relative overflow-x-auto overscroll-x-contain px-1 pb-1.5">
        <div className="flex w-max gap-1 md:gap-[2px]">
          {weeks.map((w, i) => (
            <div key={w[0]} className="flex flex-col gap-1 md:gap-[2px]">
              <span aria-hidden className="relative mb-0.5 block h-4 text-xs text-muted-foreground">
                <span className="absolute left-0">{months[i]}</span>
              </span>
              {w.map((d) => {
                const says = `${longDay(d)}: ${factsOf(byDay.get(d), show)}`
                return (
                  <Link
                    key={d}
                    to="/activity/{-$day}"
                    params={{ day: d === today ? undefined : d }}
                    search={(s) => ({ side: s.side, show: show === 'all' ? undefined : show })}
                    replace
                    resetScroll={false}
                    preload={false}
                    data-day={d}
                    title={says}
                    aria-label={says}
                    // Its own mark: today's address starts every other day's, so the router would call it current too.
                    activeOptions={{ exact: true, includeSearch: false }}
                    data-on={d === day ? '' : undefined}
                    tabIndex={d === day || (!inGrid && d === today) ? 0 : -1}
                    className={cn(
                      SQUARE,
                      'block outline-none hover:ring-2 hover:ring-foreground/40 focus-visible:ring-2 focus-visible:ring-ring data-[on]:ring-2 data-[on]:ring-foreground',
                      COLOURS[shadeOf(byDay.get(d), show)],
                    )}
                  />
                )
              })}
            </div>
          ))}
        </div>
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-xs text-muted-foreground">
        <span>Words a day:</span>
        {SHADES.map((from, i) => (
          <span key={from} className="flex items-center gap-1.5">
            <span aria-hidden className={cn('size-3 rounded-[3px]', COLOURS[i + 1])} />
            {i === 0 ? `under ${SHADES[1]}` : `${from.toLocaleString('en')}+`}
          </span>
        ))}
      </div>
    </div>
  )
}
