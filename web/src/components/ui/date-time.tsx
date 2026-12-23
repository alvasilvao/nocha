// Picking a day or a time with a mouse, in Nocha's own look. On a finger's device the fields here
// stay the phone's own inputs, whose pickers are better there (hooks/use-touch.ts).
import { CalendarDays, ChevronLeft, ChevronRight, Clock } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '#/components/ui/popover'
import { useTouch } from '#/hooks/use-touch'
import { addDays, DAY_NAMES, MON, mondayOf, MONTHS, parseDay, WEEKDAYS } from '#/lib/calendar'
import { ymd } from '#/lib/dates'
import { parseTime } from '#/lib/time-input'
import { cn } from '#/lib/utils'

/** The same day another month, or that month's last day when it's shorter. */
const addMonths = (d: Date, n: number) => {
  const last = new Date(d.getFullYear(), d.getMonth() + n + 1, 0).getDate()
  return new Date(d.getFullYear(), d.getMonth() + n, Math.min(d.getDate(), last))
}

const STEPS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }

const icon = 'grid size-8 cursor-pointer place-items-center rounded-md outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50'

/** A month to pick a day from, Monday first. Arrows move by day and week, Page Up and Down by month. */
function MonthGrid({ value, min, onPick }: { value: string; min?: string; onPick: (day: string) => void }) {
  const today = ymd(new Date())
  const [at, setAt] = useState(() => parseDay(value || today))
  const focused = useRef<HTMLButtonElement>(null)
  const moved = useRef(true)
  useEffect(() => {
    if (moved.current) focused.current?.focus()
    moved.current = false
  }, [at])
  const from = mondayOf(new Date(at.getFullYear(), at.getMonth(), 1))
  return (
    <div className="w-64 p-2">
      <div className="flex items-center gap-1">
        <span className="flex-1 pl-1.5 text-sm font-semibold">
          {MONTHS[at.getMonth()]} {at.getFullYear()}
        </span>
        <button type="button" className={icon} aria-label="Month before" onClick={() => setAt(addMonths(at, -1))}>
          <ChevronLeft className="size-4" />
        </button>
        <button type="button" className={icon} aria-label="Month after" onClick={() => setAt(addMonths(at, 1))}>
          <ChevronRight className="size-4" />
        </button>
      </div>
      <div className="grid grid-cols-7 pt-1 text-center text-[11px] font-medium text-muted-foreground">
        {WEEKDAYS.map((w) => (
          <span key={w} className="py-1">
            {w.slice(0, 2)}
          </span>
        ))}
      </div>
      <div
        className="grid grid-cols-7"
        onKeyDown={(e) => {
          const next = STEPS[e.key]
            ? addDays(at, STEPS[e.key])
            : e.key === 'PageUp'
              ? addMonths(at, -1)
              : e.key === 'PageDown'
                ? addMonths(at, 1)
                : null
          if (!next) return
          e.preventDefault()
          moved.current = true
          setAt(next)
        }}
      >
        {Array.from({ length: 42 }, (_, i) => {
          const d = addDays(from, i)
          const key = ymd(d)
          const here = key === ymd(at)
          return (
            <button
              key={key}
              ref={here ? focused : undefined}
              type="button"
              tabIndex={here ? 0 : -1}
              disabled={!!min && key < min}
              onClick={() => onPick(key)}
              aria-label={`${DAY_NAMES[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`}
              aria-pressed={key === value}
              className={cn(
                icon,
                'mx-auto text-sm tabular-nums disabled:pointer-events-none disabled:opacity-35',
                d.getMonth() !== at.getMonth() && 'text-muted-foreground/60',
                key === today && 'font-bold text-primary',
                key === value && 'bg-primary font-semibold text-primary-foreground hover:bg-primary',
              )}
            >
              {d.getDate()}
            </button>
          )
        })}
      </div>
      <button
        type="button"
        disabled={!!min && today < min}
        onClick={() => onPick(today)}
        className="mt-1 w-full cursor-pointer rounded-md py-1.5 text-sm text-muted-foreground hover:bg-accent disabled:hidden"
      >
        Today
      </button>
    </div>
  )
}

/** A button (the children) that opens the month. */
export function DatePopover({ value, min, onChange, children }: { value: string; min?: string; onChange: (day: string) => void; children: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="end" onOpenAutoFocus={(e) => e.preventDefault()}>
        <MonthGrid
          value={value}
          min={min}
          onPick={(day) => {
            onChange(day)
            setOpen(false)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}

const box = 'flex items-center gap-1 rounded-md border bg-background pr-1 focus-within:ring-[3px] focus-within:ring-ring/50'

/** A day, shown as "Wed 23 Dec 2026", picked from the month. */
export function DateField({ value, min, onChange, label, className }: { value: string; min?: string; onChange: (day: string) => void; label: string; className?: string }) {
  const d = value ? parseDay(value) : null
  return (
    <DatePopover value={value} min={min} onChange={onChange}>
      <button type="button" aria-label={label} className={cn(box, 'h-8 cursor-pointer justify-between pl-2 text-sm tabular-nums outline-none', className)}>
        <span className="truncate">{d ? `${DAY_NAMES[d.getDay()].slice(0, 3)} ${d.getDate()} ${MON[d.getMonth()]} ${d.getFullYear()}` : 'No date'}</span>
        <CalendarDays className="mx-1 size-4 shrink-0 text-muted-foreground" />
      </button>
    </DatePopover>
  )
}

const HALF_HOURS = Array.from({ length: 48 }, (_, i) => `${String(i >> 1).padStart(2, '0')}:${i % 2 ? '30' : '00'}`)

/** A time ('18:30'): typed, or picked from the half hours. On a phone, the phone's own wheel. */
export function TimeField({
  value,
  onChange,
  label,
  className,
  step,
}: {
  value: string
  onChange: (time: string) => void
  label: string
  className?: string
  /** Seconds, for the phone's wheel. */
  step?: number
}) {
  const touch = useTouch()
  const [open, setOpen] = useState(false)
  /** What's being typed, until it is a time. */
  const [typed, setTyped] = useState<string | null>(null)
  if (touch) return <input type="time" step={step} value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} className={cn('rounded-md border bg-background px-2 text-[16px] tabular-nums', className)} />

  const commit = () => {
    const time = typed === null ? null : parseTime(typed)
    if (time) onChange(time)
    setTyped(null)
  }
  // The list opens at the half hour of the time it has.
  const near = HALF_HOURS.filter((t) => t <= value).at(-1) ?? HALF_HOURS[0]
  return (
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverAnchor asChild>
        <span className={cn(box, 'h-8', className)}>
          <input
            value={typed ?? value}
            onChange={(e) => {
              // A whole time takes effect as it's typed, so Enter saves the form with it.
              const whole = /^\d{2}:\d{2}$/.test(e.target.value) ? parseTime(e.target.value) : null
              setTyped(whole ? null : e.target.value)
              if (whole) onChange(whole)
            }}
            onFocus={(e) => e.target.select()}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && typed !== null) {
                e.preventDefault()
                commit()
              }
              if (e.key === 'ArrowDown') setOpen(true)
            }}
            aria-label={label}
            inputMode="numeric"
            className="w-full min-w-12 bg-transparent pl-2 text-sm tabular-nums outline-none"
          />
          <PopoverTrigger asChild>
            <button type="button" aria-label={`${label}: pick from a list`} className={cn(icon, 'size-6 shrink-0')}>
              <Clock className="size-4 text-muted-foreground" />
            </button>
          </PopoverTrigger>
        </span>
      </PopoverAnchor>
      <PopoverContent
        align="start"
        className="max-h-64 w-(--radix-popover-trigger-width) min-w-28 overflow-y-auto p-1"
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          const at = (e.target as HTMLElement).querySelector<HTMLElement>(`[data-time="${near}"]`)
          at?.scrollIntoView({ block: 'center' })
          at?.focus()
        }}
      >
        {HALF_HOURS.map((t) => (
          <button
            key={t}
            data-time={t}
            type="button"
            onClick={() => {
              setTyped(null)
              onChange(t)
              setOpen(false)
            }}
            className={cn('block w-full cursor-pointer rounded-md px-3 py-1.5 text-left text-sm tabular-nums outline-none hover:bg-accent focus-visible:bg-accent', t === value && 'font-semibold text-primary')}
          >
            {t}
          </button>
        ))}
      </PopoverContent>
    </Popover>
  )
}
