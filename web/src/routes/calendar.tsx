import { createFileRoute, useNavigate, useRouter } from '@tanstack/react-router'
import { ChevronDown, ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { CalendarItem } from '#/components/CalendarItem'
import { IconTile } from '#/components/IconTile'
import { PaneHeader } from '#/components/PaneHeader'
import { Button } from '#/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '#/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { addTodoOn, getCalendar, moveTodo } from '#/functions/calendar'
import { setTodoDone } from '#/functions/todos'
import { undoCapture } from '#/functions/voice'
import type { CalItem, CalKind } from '#/functions/calendar'
import { hm, pad, weekOf, ymd } from '#/lib/dates'
import { closeOverlay, openOverlay } from '#/lib/overlay'
import { useTabAgain } from '#/lib/tab-again'
import { haptic, hapticOnRelease } from '#/lib/haptics'
import { SWIPE_EASE, TAB_EDGE_PX, keepsDrag, trackSpeed } from '#/lib/swipe'
import { cn } from '#/lib/utils'
import { isNarrow, prefersReducedMotion } from '#/lib/viewport'

// What Nocha already knows, on a calendar as Google's: daily notes, dated to-dos (📅 YYYY-MM-DD),
// reminders, posts that came in and runs to come. Views: a day, 3 or 4 days, a week (hours down the
// side), the month, and an agenda. The view and what's shown are remembered on this device.
// Long-pressing an empty spot in a day's hours (drag to stretch it; with a mouse, click and drag)
// adds a to-do for that timeframe, as Google's new event; a long-press in the all-day strip or on a
// month's day, its +, or C adds one for the day. A tap opens a thing in place (?open=, as a thread
// opens in its channel: components/CalendarItem.tsx). Phone: swipe sideways for the period before or
// after (from the very edge: the tab beside, as on other tabs); pinch to show more or fewer days
// (the days follow the fingers; let go past a little way and it zooms, on the day under them).
// No outside calendar yet.

type View = 'day' | '3day' | '4day' | 'week' | 'month' | 'agenda'
type Search = { view?: View; date?: string; open?: string }

const VIEWS: { id: View; label: string; key: string }[] = [
  { id: 'day', label: 'Day', key: 'D' },
  { id: '3day', label: '3 days', key: '' },
  { id: '4day', label: '4 days', key: 'X' },
  { id: 'week', label: 'Week', key: 'W' },
  { id: 'month', label: 'Month', key: 'M' },
  { id: 'agenda', label: 'Agenda', key: 'A' },
]
const isView = (v: unknown): v is View => VIEWS.some((x) => x.id === v)

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/
const AGENDA_DAYS = 30

export const Route = createFileRoute('/calendar')({
  // ?day= and ?month= were the first version's links: still understood.
  validateSearch: (s: Record<string, unknown>): Search => {
    const date =
      typeof s.date === 'string' && DAY_RE.test(s.date)
        ? s.date
        : typeof s.day === 'string' && DAY_RE.test(s.day)
          ? s.day
          : typeof s.month === 'string' && /^\d{4}-\d{2}$/.test(s.month)
            ? `${s.month}-01`
            : undefined
    const open = typeof s.open === 'string' && s.open ? s.open : undefined
    return { view: isView(s.view) ? s.view : undefined, date, open }
  },
  loaderDeps: ({ search }) => ({ view: search.view ?? 'week', date: search.date }),
  // The period on screen and the ones either side, so a swipe shows them as it goes (usePeriodGestures).
  loader: ({ deps }) => {
    const anchor = parseDay(deps.date ?? ymd(new Date()))
    const before = rangeOf(deps.view, stepOf(deps.view, anchor, -1))
    const after = rangeOf(deps.view, stepOf(deps.view, anchor, 1))
    return getCalendar({ data: { from: ymd(before.from), to: ymd(addDays(after.from, after.days - 1)) } })
  },
  head: () => ({ meta: [{ title: 'Calendar · Nocha' }] }),
  component: CalendarPage,
})

// ── Dates ───────────────────────────────────────────────────────────────────────────────

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const MON = MONTHS.map((m) => m.slice(0, 3))

function parseDay(s: string) {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}
const monthOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
const mondayOf = (d: Date) => addDays(d, -((d.getDay() + 6) % 7))

/** The days a view shows around `anchor`: a month is the six weeks (Monday first) that hold it. */
function rangeOf(view: View, anchor: Date): { from: Date; days: number } {
  switch (view) {
    case 'day':
      return { from: anchor, days: 1 }
    case '3day':
      return { from: anchor, days: 3 }
    case '4day':
      return { from: anchor, days: 4 }
    case 'week':
      return { from: mondayOf(anchor), days: 7 }
    case 'month':
      return { from: mondayOf(new Date(anchor.getFullYear(), anchor.getMonth(), 1)), days: 42 }
    case 'agenda':
      return { from: anchor, days: AGENDA_DAYS }
  }
}

/** The anchor one step back or on (‹ ›): a day, 3 or 4 days, a week, a month, the agenda's span. */
function stepOf(view: View, anchor: Date, dir: 1 | -1) {
  if (view === 'month') return new Date(anchor.getFullYear(), anchor.getMonth() + dir, 1)
  const n = { day: 1, '3day': 3, '4day': 4, week: 7, agenda: AGENDA_DAYS }[view]
  return addDays(anchor, n * dir)
}

/** The header's title: "December 2026", "Dec – Jan 2027"; `short` for the phone: "Dec 2026", "Dec – Jan". */
function titleOf(view: View, from: Date, days: number, anchor: Date, short = false) {
  const to = addDays(from, days - 1)
  if (short) {
    const a = view === 'month' ? anchor : from
    if (view === 'agenda') return `From ${from.getDate()} ${MON[from.getMonth()]}`
    return view === 'month' || from.getMonth() === to.getMonth()
      ? `${MON[a.getMonth()]} ${a.getFullYear()}`
      : `${MON[from.getMonth()]} – ${MON[to.getMonth()]}`
  }
  if (view === 'month') return `${MONTHS[anchor.getMonth()]} ${anchor.getFullYear()}`
  if (view === 'agenda') return `${from.getDate()} ${MON[from.getMonth()]} – ${to.getDate()} ${MON[to.getMonth()]}`
  if (from.getMonth() === to.getMonth()) return `${MONTHS[from.getMonth()]} ${from.getFullYear()}`
  return from.getFullYear() === to.getFullYear()
    ? `${MON[from.getMonth()]} – ${MON[to.getMonth()]} ${to.getFullYear()}`
    : `${MON[from.getMonth()]} ${from.getFullYear()} – ${MON[to.getMonth()]} ${to.getFullYear()}`
}

/** Pinch out (in, fewer days): the month, a week, 3 days, a day. 4 days and the agenda step to the nearest. */
const ZOOM: View[] = ['month', 'week', '3day', 'day']
function zoomOf(view: View, dir: 'in' | 'out'): View | null {
  const at = view === '4day' ? 1.5 : view === 'agenda' ? 1 : ZOOM.indexOf(view)
  return ZOOM[dir === 'in' ? Math.floor(at) + 1 : Math.ceil(at) - 1] ?? null
}

// ── What's shown (remembered on this device) ────────────────────────────────────────────

const KINDS: { kind: CalKind; label: string; dot: string }[] = [
  { kind: 'note', label: 'Daily notes', dot: 'bg-muted-foreground/50' },
  { kind: 'todo', label: 'To-dos due', dot: 'bg-emerald-500' },
  { kind: 'reminder', label: 'Reminders', dot: 'bg-amber-500' },
  { kind: 'post', label: 'Bot posts', dot: 'bg-sky-500' },
  { kind: 'job', label: 'Scheduled runs', dot: 'bg-violet-500' },
]
const DOT = Object.fromEntries(KINDS.map((k) => [k.kind, k.dot])) as Record<CalKind, string>

const PREFS_KEY = 'nocha.calendar'
/** A new to-do's length in the hours (minutes), as Google's default event duration. */
const LENGTHS = [15, 20, 30, 45, 60] as const
const DEFAULT_LENGTH = 20
type Prefs = { view: View; hidden: CalKind[]; length: number }

/** The view when none was chosen on this device: a week is too narrow to read on a phone. */
const defaultView = (): View => (isNarrow() ? '3day' : 'week')

function readPrefs(): Prefs {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}')
    return {
      view: isView(p.view) ? p.view : defaultView(),
      hidden: Array.isArray(p.hidden) ? p.hidden : [],
      length: LENGTHS.includes(p.length) ? p.length : DEFAULT_LENGTH,
    }
  } catch {
    return { view: defaultView(), hidden: [], length: DEFAULT_LENGTH }
  }
}
const writePrefs = (p: Partial<Prefs>) => {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ ...readPrefs(), ...p }))
  } catch {}
}

// ── Page ────────────────────────────────────────────────────────────────────────────────

function CalendarPage() {
  const { items, now: loadedAt } = Route.useLoaderData()
  const search = Route.useSearch()
  const navigate = useNavigate({ from: '/calendar' })
  const today = ymd(new Date(loadedAt))
  const view = search.view ?? 'week'
  const anchor = parseDay(search.date ?? today)
  const { from, days } = rangeOf(view, anchor)
  const router = useRouter()

  const [hidden, setHidden] = useState<CalKind[]>([])
  const [length, setLength] = useState(DEFAULT_LENGTH)
  // The view last used here, when the link didn't say (the rail's Calendar icon).
  useEffect(() => {
    const p = readPrefs()
    setHidden(p.hidden)
    setLength(p.length)
    if (!search.view && p.view !== 'week') void navigate({ search: (s) => ({ ...s, view: p.view }), replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const go = (s: Search) => {
    if (s.view) writePrefs({ view: s.view })
    // Changing view keeps the date being looked at, as Google does; what's open stays open.
    return navigate({
      search: (cur) => {
        const date = 'date' in s ? s.date : cur.date
        return { view: s.view ?? cur.view ?? view, date: date === today ? undefined : date, open: cur.open }
      },
      replace: true,
    })
  }
  // The Calendar tab tapped again (lib/tab-again.ts): back to today, in the same view, the hours at now.
  // The Today button and T too, even when today is already on screen.
  const [recenter, setRecenter] = useState(0)
  const goToday = () => {
    setRecenter((n) => n + 1)
    return go({ date: today })
  }
  useTabAgain('/calendar', () => void goToday())
  const toggle = (k: CalKind) => {
    const next = hidden.includes(k) ? hidden.filter((x) => x !== k) : [...hidden, k]
    setHidden(next)
    writePrefs({ hidden: next })
  }
  const step = (dir: 1 | -1) => go({ date: ymd(stepOf(view, anchor, dir)) })
  /** Pinch or ⌘-scroll: one step towards more days (out) or fewer (in), around `focal` (the day under the fingers). */
  const zoomTarget = (dir: 'in' | 'out', focal: string | null): Search | null => {
    const next = zoomOf(view, dir)
    if (!next) return null
    if (!focal) return { view: next }
    // 3 and 4 days: the day under the fingers second, so it stays near where it was.
    const date = next === '3day' || next === '4day' ? ymd(addDays(parseDay(focal), -1)) : focal
    return { view: next, date }
  }
  const zoom = (dir: 'in' | 'out', focal: string | null) => {
    const to = zoomTarget(dir, focal)
    if (to) return go(to)
  }
  /** Two fingers down: load both zooms' days while the pinch goes on, so letting go doesn't wait. */
  const preloadZoom = (focal: string | null) => {
    for (const dir of ['in', 'out'] as const) {
      const to = zoomTarget(dir, focal)
      if (!to) continue
      const date = to.date ?? search.date
      void router.preloadRoute({ to: '/calendar', search: { view: to.view, date: date === today ? undefined : date } }).catch(() => {})
    }
  }

  // ?open=<id>: one thing open beside the calendar (over it on a phone), by the rule for what opens
  // over a page (lib/overlay.ts): Back (and the swipe) closes it, and so does closing.
  const openId = search.open
  const openItem = (id: string) => {
    if (id === openId) return
    openOverlay(router, router.buildLocation({ to: '/calendar', search: { ...search, open: id } }).href, { open: !!openId })
  }
  const closeItem = () => closeOverlay(router, router.buildLocation({ to: '/calendar', search: { ...search, open: undefined } }).href)
  const onBodyClick = useInApp(openItem)
  const body = useRef<HTMLDivElement>(null)
  // 3 and 4 days move by whole days (as Google's): a swipe lands on the nearest day.
  const byDays = view === '3day' || view === '4day' ? days : null
  const shift = (n: number) => go({ date: ymd(addDays(anchor, n)) })
  const zoomIn = useRef<ZoomEntry | null>(null)
  usePeriodGestures(body, { step, shift, byDays, zoom, preloadZoom, canZoom: (dir) => !!zoomOf(view, dir), zoomIn })
  const openDay = (day: string) => go({ view: 'day', date: day })
  const [adding, setAdding] = useState<Draft | null>(null)
  const addOn = (day: string) => setAdding({ day })
  /**
   * A to-do dragged to another day or time, into the hours from the all-day strip or back out
   * (`to.start` unset: all day): its line changes in its note; Undo moves it back.
   */
  const moveTo = async (item: CalItem, to: Draft) => {
    if (!item.ref) return
    const start = to.start ?? null
    const r = await moveTodo({ data: { ...item.ref, day: to.day, start, end: start === null ? null : (to.end ?? null) } }).catch((e: unknown) => {
      toast.error(e instanceof Error ? e.message : "Couldn't move it")
      return null
    })
    await router.invalidate()
    if (!r) return
    const d = parseDay(to.day)
    const minOf = (ms: number) => new Date(ms).getHours() * 60 + new Date(ms).getMinutes()
    const wasStart = item.time === null ? null : minOf(item.time)
    const wasEnd = item.end ? minOf(item.end) || 24 * 60 : null
    const resized = start !== null && to.day === item.day && start === wasStart
    const where = `${DAY_SHORT[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]}`
    toast(resized ? `Now until ${hhmm(to.end ?? start)}` : `Moved to ${where}, ${start === null ? 'all day' : hhmm(start)}`, {
      icon: '↕️',
      action: {
        label: 'Undo',
        onClick: async () => {
          await moveTodo({
            data: {
              noteId: item.ref!.noteId,
              line: item.ref!.line,
              raw: r.raw,
              day: item.day,
              start: wasStart,
              end: wasEnd,
            },
          }).catch(() => toast('It was changed since, so it stays'))
          router.invalidate()
        },
      },
    })
  }

  const [jumping, setJumping] = useState(false)
  useShortcuts({ go, step, goToday, add: () => addOn(search.date ?? today), jump: () => setJumping(true) })

  const byDay = new Map<string, CalItem[]>()
  for (const it of items) {
    if (hidden.includes(it.kind)) continue
    const list = byDay.get(it.day)
    if (list) list.push(it)
    else byDay.set(it.day, [it])
  }
  const dayList = Array.from({ length: days }, (_, i) => ymd(addDays(from, i)))
  const before = stepOf(view, anchor, -1)
  const after = stepOf(view, anchor, 1)
  // The hours views: the days before, these and the days after, as one strip.
  const stripFrom = rangeOf(view, before).from
  const stripDays = Array.from({ length: days * 3 }, (_, i) => ymd(addDays(stripFrom, i)))
  // A swipe left the days moved: put them back as the new period draws (it shows what they showed).
  const period = `${view}:${ymd(anchor)}`
  useLayoutEffect(() => {
    body.current?.querySelectorAll<HTMLElement>('[data-strip]').forEach((el) => {
      for (const a of el.getAnimations()) a.cancel()
      el.style.translate = ''
    })
    // A pinch let go: the new view carries on the fingers' motion into place, before it's painted.
    const z = zoomIn.current
    zoomIn.current = null
    const node = body.current
    if (z && node) enterZoom(node, z)
  }, [period])
  const showsToday = dayList.includes(today) && (view !== 'month' || monthOf(anchor) === today.slice(0, 7))

  return (
    // Wide, with a thing open: the header runs across the top, the calendar and the thing under it
    // side by side, each scrolling on its own (as a thread under a channel's header).
    <div
      className={cn(
        openId && 'lg:grid lg:h-full lg:grid-cols-[minmax(0,1fr)_minmax(340px,34%)] lg:grid-rows-[auto_minmax(0,1fr)]',
      )}
    >
      {/* Otherwise no box of its own: the header sticks in the page's scroller, as on every page. */}
      <div className={cn('contents', openId && 'lg:col-span-2 lg:block')}>
      <PaneHeader
        title={
          <GoToDate selected={ymd(anchor)} today={today} open={jumping} onOpenChange={setJumping} onPick={(day) => go({ date: day })}>
            <span className="md:hidden">{titleOf(view, from, days, anchor, true)}</span>
            <span className="hidden md:inline">{titleOf(view, from, days, anchor)}</span>
          </GoToDate>
        }
        icon={
          <span className="hidden md:contents">
            <IconTile icon="📅" size="sm" />
          </span>
        }
      >
        <div className="flex items-center gap-0.5">
          <Button variant="ghost" size="sm" className={cn('px-2', showsToday && search.date === undefined && 'text-muted-foreground')} onClick={() => void goToday()}>
            Today
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label="Previous" title="Previous (K)" onClick={() => step(-1)}>
            <ChevronLeft />
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label="Next" title="Next (J)" onClick={() => step(1)}>
            <ChevronRight />
          </Button>
          <ViewMenu
            view={view}
            hidden={hidden}
            length={length}
            onView={(v) => go({ view: v })}
            onToggle={toggle}
            onLength={(n) => {
              setLength(n)
              writePrefs({ length: n })
            }}
          />
        </div>
      </PaneHeader>
      </div>
    {/* The header isn't in this scroller when a thing is open: what sticks under it sticks at the top. */}
    <div className={cn(openId && 'lg:h-full lg:min-w-0 lg:overflow-y-auto lg:[--under-head:0px]')}>
      <div ref={body} data-period-swipe onClick={onBodyClick}>
        {view === 'month' ? (
          <Panes
            anchors={[before, anchor, after]}
            render={(a) => (
              <MonthView anchor={a} from={rangeOf('month', a).from} byDay={byDay} today={today} onPick={(d) => go({ date: d })} onOpenDay={openDay} onAdd={addOn} />
            )}
          />
        ) : view === 'agenda' ? (
          <Panes
            anchors={[before, anchor, after]}
            render={(a) => (
              <AgendaView days={Array.from({ length: AGENDA_DAYS }, (_, i) => ymd(addDays(a, i)))} byDay={byDay} today={today} onOpenDay={openDay} onAdd={addOn} />
            )}
          />
        ) : (
          <TimeGrid
            days={stripDays}
            perPeriod={days}
            byDay={byDay}
            today={today}
            single={view === 'day'}
            focus={`${period}:${recenter}`}
            showsToday={showsToday}
            onOpenDay={openDay}
            onAdd={setAdding}
            pending={adding}
            length={length}
            onMove={moveTo}
          />
        )}
      </div>
      <AddTodoDialog draft={adding} today={today} length={length} onClose={() => setAdding(null)} />
    </div>
      {openId && (
        <CalendarItem
          key={openId}
          item={items.find((x) => x.id === openId)}
          items={items}
          onClose={closeItem}
          onShowDay={(day) => void go({ date: day })}
        />
      )}
    </div>
  )
}

function ViewMenu({
  view,
  hidden,
  length,
  onView,
  onToggle,
  onLength,
}: {
  view: View
  hidden: CalKind[]
  length: number
  onView: (v: View) => void
  onToggle: (k: CalKind) => void
  onLength: (n: number) => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="ml-1 gap-1">
          {VIEWS.find((v) => v.id === view)?.label}
          <ChevronDown className="size-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuRadioGroup value={view} onValueChange={(v) => isView(v) && onView(v)}>
          {VIEWS.map((v) => (
            <DropdownMenuRadioItem key={v.id} value={v.id}>
              {v.label}
              {v.key && <DropdownMenuShortcut className="hidden md:inline">{v.key}</DropdownMenuShortcut>}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs text-muted-foreground">Show</DropdownMenuLabel>
        {KINDS.map((k) => (
          <DropdownMenuCheckboxItem
            key={k.kind}
            checked={!hidden.includes(k.kind)}
            onCheckedChange={() => onToggle(k.kind)}
            onSelect={(e) => e.preventDefault()}
          >
            <span className={cn('size-2 rounded-full', k.dot)} />
            {k.label}
          </DropdownMenuCheckboxItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs text-muted-foreground">New to-do lasts</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={String(length)} onValueChange={(v) => onLength(Number(v))}>
          {LENGTHS.map((n) => (
            <DropdownMenuRadioItem key={n} value={String(n)} onSelect={(e) => e.preventDefault()}>
              {n === 60 ? '1 hour' : `${n} min`}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * The header's title, as a button: a month to pick a day from (G), as Google's "go to date". Its
 * ‹ › go through the months without moving the calendar; a day goes there, in the view on screen.
 */
function GoToDate({
  selected,
  today,
  open,
  onOpenChange,
  onPick,
  children,
}: {
  selected: string
  today: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onPick: (day: string) => void
  children: React.ReactNode
}) {
  const [month, setMonth] = useState(() => parseDay(selected))
  // Each time it opens, on the month of the day on screen.
  useEffect(() => {
    if (open) setMonth(parseDay(selected))
  }, [open, selected])
  const first = new Date(month.getFullYear(), month.getMonth(), 1)
  const from = mondayOf(first)
  const shift = (n: number) => setMonth(new Date(first.getFullYear(), first.getMonth() + n, 1))
  const pick = (day: string) => {
    onOpenChange(false)
    onPick(day)
  }
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <button type="button" title="Go to a date (G)" className="-mx-1.5 inline-flex min-w-0 items-center gap-1 rounded-md px-1.5 hover:bg-accent">
          <span className="truncate">{children}</span>
          <ChevronDown className="size-3.5 shrink-0 opacity-50" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72 p-2">
        <div className="flex items-center gap-1 pb-1">
          <span className="flex-1 pl-1 text-sm font-semibold">
            {MONTHS[first.getMonth()]} {first.getFullYear()}
          </span>
          <Button variant="ghost" size="icon-sm" aria-label="Month before" onClick={() => shift(-1)}>
            <ChevronLeft />
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label="Month after" onClick={() => shift(1)}>
            <ChevronRight />
          </Button>
        </div>
        <div className="grid grid-cols-[1.25rem_repeat(7,minmax(0,1fr))] place-items-center gap-y-0.5 text-center">
          <span />
          {WEEKDAYS.map((w) => (
            <span key={w} className="py-1 text-[11px] font-medium text-muted-foreground">
              {w[0]}
            </span>
          ))}
          {Array.from({ length: 42 }, (_, i) => {
            const d = addDays(from, i)
            const key = ymd(d)
            return [
              i % 7 === 0 ? (
                <span key={`w${i}`} className="text-[10px] text-muted-foreground/70 tabular-nums">
                  {weekOf(d)}
                </span>
              ) : null,
              <button
                key={key}
                type="button"
                onClick={() => pick(key)}
                aria-label={`${DAY_NAMES[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`}
                className={cn(
                  'grid size-8 place-items-center rounded-full text-[13px] tabular-nums hover:bg-accent',
                  d.getMonth() !== first.getMonth() && 'text-muted-foreground/50',
                  key === selected && key !== today && 'bg-accent font-semibold ring-1 ring-primary',
                  key === today && 'bg-primary font-bold text-primary-foreground hover:bg-primary/90',
                )}
              >
                {d.getDate()}
              </button>,
            ]
          })}
        </div>
        <div className="flex justify-end pt-1">
          <Button variant="ghost" size="sm" onClick={() => pick(today)}>
            Today
          </Button>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Google's keys: D, X (4 days), W, M, A to change view; T today; J/N next, K/P back; C a to-do; G go to a date. */
function useShortcuts({
  go,
  step,
  goToday,
  add,
  jump,
}: {
  go: (s: Search) => unknown
  step: (d: 1 | -1) => void
  goToday: () => unknown
  add: () => void
  jump: () => void
}) {
  const latest = useRef({ go, step, goToday, add, jump })
  latest.current = { go, step, goToday, add, jump }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return
      const t = e.target as HTMLElement | null
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
      const { go, step, goToday, add, jump } = latest.current
      const views: Record<string, View> = { d: 'day', x: '4day', w: 'week', m: 'month', a: 'agenda' }
      const k = e.key.toLowerCase()
      if (views[k]) go({ view: views[k] })
      else if (k === 't') goToday()
      else if (k === 'c') add()
      else if (k === 'g') jump()
      else if (k === 'j' || k === 'n') step(1)
      else if (k === 'k' || k === 'p') step(-1)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}

/**
 * A tap on a thing (data-open) opens it in place; ⌘/Ctrl-click still opens where it lives. Nocha
 * links (and links inside a to-do's text) open in place, without reloading the app.
 */
function useInApp(open: (id: string) => void) {
  const router = useRouter()
  return (e: React.MouseEvent) => {
    if (!(e.target instanceof Element) || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
    const a = e.target.closest('a')
    const thing = e.target.closest<HTMLElement>('[data-open]')
    // A link inside a to-do's text is its own; the thing's own link (or no link) opens the thing.
    if (thing?.dataset.open && (!a || a === thing || !thing.contains(a))) {
      e.preventDefault()
      return open(thing.dataset.open)
    }
    const nocha = e.target.closest('a[data-internal], a[data-nocha]')
    if (!nocha) return
    e.preventDefault()
    router.history.push(nocha.getAttribute('href') ?? '/')
  }
}

const dayLabel = (day: string, today: string) => {
  const diff = Math.round((parseDay(day).getTime() - parseDay(today).getTime()) / 86_400_000)
  return diff === 0 ? 'Today' : diff === 1 ? 'Tomorrow' : diff === -1 ? 'Yesterday' : null
}

// ── Day, 3 days, 4 days, week: hours down the side ──────────────────────────────────────

const HOUR_PX = 56
/** Things at a time have no end: each takes this long on the grid. */
const SLOT_MIN = 20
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

const BLOCK: Partial<Record<CalKind, string>> = {
  todo: 'bg-emerald-500/20 border-emerald-500',
  reminder: 'bg-amber-500/25 border-amber-500 font-medium',
  post: 'bg-sky-500/15 border-sky-500',
  job: 'bg-transparent border-violet-500 border-dashed text-muted-foreground',
}
const CHIP: Partial<Record<CalKind, string>> = {
  note: 'bg-muted text-muted-foreground',
  todo: 'bg-emerald-500/20',
}

/**
 * The month or agenda with the one before and the one after beside it, off screen, for a swipe to
 * bring in (usePeriodGestures moves [data-strip]). Only this one sets the height; the others are
 * cut to it while they slide.
 */
function Panes({ anchors, render }: { anchors: [Date, Date, Date]; render: (anchor: Date) => React.ReactNode }) {
  return (
    <div className="overflow-clip">
      <div data-strip className="relative">
        <div inert aria-hidden className="absolute inset-y-0 right-full w-full overflow-clip">
          {render(anchors[0])}
        </div>
        {render(anchors[1])}
        <div inert aria-hidden className="absolute inset-y-0 left-full w-full overflow-clip">
          {render(anchors[2])}
        </div>
      </div>
    </div>
  )
}

/**
 * Day, 3 days, 4 days, week. `days` are three periods (before, this, after) of `perPeriod` days, as
 * one strip, the one on screen in the middle: a swipe slides the strip (usePeriodGestures), the
 * hours staying where they are, and the days either side come in as they are.
 */
function TimeGrid({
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
                      <span className="-ml-1 size-2.5 rounded-full bg-red-500" />
                      <span className="h-0.5 flex-1 bg-red-500" />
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
      style={{ top: p.top + 1, height: p.height - 2, left: `calc(${p.col * w}% + 1px)`, width: `calc(${w}% - 2px)` }}
    >
      {item.kind === 'todo' ? <TodoTick item={item} /> : <span className="shrink-0">{item.icon}</span>}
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

/**
 * A to-do's circle: a tap ticks it (or unticks it) in its note, in place, without opening it or
 * starting a drag (the gestures leave [data-tick] alone). Undo in the toast.
 */
function TodoTick({ item, className, big }: { item: CalItem; className?: string; big?: boolean }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const done = !!item.done
  const set = async (to: boolean, raw: string) => {
    const r = await setTodoDone({ data: { noteId: item.ref!.noteId, line: item.ref!.line, raw, done: to } }).catch(() => null)
    if (!r?.ok) toast.error(r?.error ?? "Couldn't change it")
    await router.invalidate()
    return r?.ok ? r : null
  }
  const tick = async (e: React.MouseEvent | React.KeyboardEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (!item.ref || busy) return
    haptic()
    setBusy(true)
    const r = await set(!done, item.ref.raw).finally(() => setBusy(false))
    if (!r) return
    toast(done ? 'Not done' : 'Done', {
      icon: done ? '☐' : '✅',
      action: {
        label: 'Undo',
        onClick: () => {
          void set(done, r.raw)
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
        busy && 'opacity-50',
        className,
      )}
    >
      {circle}
    </span>
  )
}

/** A thing without a time, as a chip: in the all-day strip and the month grid. */
function ItemChip({ item, lifted }: { item: CalItem; lifted?: boolean }) {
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
    >
      {body}
    </a>
  )
}

// ── Month ───────────────────────────────────────────────────────────────────────────────

function MonthView({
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
                    <span key={j} className={cn('truncate rounded px-1 text-left text-[11px] leading-4', CHIP[x.kind] ?? BLOCK[x.kind])}>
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

// ── Agenda ──────────────────────────────────────────────────────────────────────────────

function AgendaView({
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

/** A week's days, as "14 – 20 Dec" or "28 Dec – 3 Jan". */
function weekSpan(d: Date) {
  const a = mondayOf(d)
  const b = addDays(a, 6)
  return a.getMonth() === b.getMonth()
    ? `${a.getDate()} – ${b.getDate()} ${MON[b.getMonth()]}`
    : `${a.getDate()} ${MON[a.getMonth()]} – ${b.getDate()} ${MON[b.getMonth()]}`
}

// ── A day as a list (month's day pane, agenda) ──────────────────────────────────────────

/** The time now, again each minute. */
function useNow() {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(t)
  }, [])
  return now
}

function DayList({ items, isToday, compactRuns = false }: { items: CalItem[]; isToday: boolean; compactRuns?: boolean }) {
  const now = useNow()
  const note = items.find((x) => x.kind === 'note')
  const allDay = items.filter((x) => x.kind === 'todo' && x.time === null)
  const timed = items
    .filter((x) => x.kind === 'reminder' || x.kind === 'post' || (x.kind === 'todo' && x.time !== null))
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
        <a href={note.href} data-nocha data-open={note.id} className="block rounded-lg px-2 py-1.5 hover:bg-accent">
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
      <span className="size-2.5 rounded-full bg-red-500" />
      <span className="h-0.5 flex-1 bg-red-500" />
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
        <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', DOT[item.kind])} />
      )}
      <span className="min-w-0 flex-1">
        {item.kind === 'todo' ? (
          <span className={cn('md block', item.done && 'text-muted-foreground line-through')} dangerouslySetInnerHTML={{ __html: item.html ?? '' }} />
        ) : (
          <span className={cn('block truncate', item.kind === 'reminder' && 'font-medium')}>
            {item.icon && item.kind !== 'reminder' && <span className="mr-1">{item.icon}</span>}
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
  const cls = 'flex cursor-pointer items-start gap-2 rounded-lg px-2 py-1.5 transition-colors hover:bg-accent'
  // A to-do's text can hold links of its own: not inside another link.
  if (item.kind === 'todo')
    return (
      <div data-open={item.id} className={cls}>
        {inner}
      </div>
    )
  return (
    <a href={item.href} data-nocha data-open={item.id} className={cls}>
      {inner}
    </a>
  )
}

// ── Adding a to-do on a day ─────────────────────────────────────────────────────────────

// ── Gestures ────────────────────────────────────────────────────────────────────────────

/**
 * What's being added (a day, and for one in the hours its start and end, minutes from midnight), or
 * moved (`moving`: the to-do's key, `title` to draw it).
 */
/** A to-do being made or moved; `allDay`: being dragged over the all-day strip. */
type Draft = { day: string; start?: number; end?: number; moving?: string; title?: string; allDay?: boolean }

const HOLD_MS = 450
const MOVE_PX = 10
const SNAP = 15
const hhmm = (min: number) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`

/**
 * The hours of a day, as Google's. On an empty spot: hold a finger (it buzzes), a block of the
 * default length (the menu's "New to-do lasts") shows there; drag to stretch it; lift, and onNew
 * gets it. On a to-do's block: hold, then drag it to another time or day (it keeps its length,
 * snapped to 15 min); lift, and onMove gets where. With a mouse, press and drag (or hold). A finger
 * that moves first is a scroll; a tap on a block still opens it. A to-do's bottom edge (data-resize):
 * hold (mouse: press) and drag to change when it ends. A to-do moves between the all-day strip and
 * the hours too: held in the strip, it takes the default length once in the hours; dragged up
 * out of the hours, it becomes all-day (its time is taken off). Returns the block being made or
 * moved, for the grid to draw. `grid` holds the strip and the hours; `hoursTop` is where the
 * hours begin on screen.
 */
function useGridGestures(
  grid: React.RefObject<HTMLDivElement | null>,
  opts: {
    length: number
    itemAt: (key: string) => CalItem | undefined
    hoursTop: () => number
    onNew: (d: Draft) => void
    onMove: (item: CalItem, to: Draft) => Promise<unknown>
  },
) {
  const [draft, setDraft] = useState<Draft | null>(null)
  const latest = useRef(opts)
  latest.current = opts

  useEffect(() => {
    const el = grid.current
    if (!el) return
    type Down = { x: number; y: number; day: string; col: HTMLElement; item: CalItem | null; resize: boolean }
    type Made =
      | { mode: 'new'; day: string; anchor: number; start: number; end: number; col: HTMLElement }
      | { mode: 'resize'; item: CalItem; key: string; day: string; start: number; end: number; was: number; col: HTMLElement }
      | { mode: 'move'; item: CalItem; key: string; day: string; start: number; end: number; length: number; grab: number; col: HTMLElement; allDay: boolean }
    let timer: ReturnType<typeof setTimeout> | undefined
    let down: Down | null = null
    let made: Made | null = null
    let swallowClick = false

    const columnAt = (x: number) =>
      [...el.querySelectorAll<HTMLElement>('[data-day]')].find((c) => {
        const r = c.getBoundingClientRect()
        return x >= r.left && x < r.right
      })
    const minuteAt = (col: HTMLElement, y: number) =>
      Math.max(0, Math.min(24 * 60 - 1, ((y - col.getBoundingClientRect().top) / HOUR_PX) * 60))
    const minutesOf = (ms: number) => {
      const d = new Date(ms)
      return d.getHours() * 60 + d.getMinutes()
    }
    const show = (m: Made) =>
      setDraft(
        m.mode === 'move' && m.allDay
          ? { day: m.day, moving: m.key, title: m.item.title, allDay: true }
          : m.mode !== 'new'
            ? { day: m.day, start: m.start, end: m.end, moving: m.key, title: m.item.title }
            : { day: m.day, start: m.start, end: m.end },
      )

    const begin = (y: number) => {
      if (!down) return
      const item = down.item
      if (item?.time != null && down.resize) {
        const start = minutesOf(item.time)
        const end = item.end ? minutesOf(item.end) || 24 * 60 : start + SLOT_MIN
        made = { mode: 'resize', item, key: keyOf(item), day: item.day, start, end, was: end, col: down.col }
      } else if (item?.time != null) {
        const start = minutesOf(item.time)
        const length = item.end ? Math.max(SNAP, Math.round((item.end - item.time) / 60_000)) : SLOT_MIN
        made = { mode: 'move', item, key: keyOf(item), day: item.day, start, end: start + length, length, grab: minuteAt(down.col, y) - start, col: down.col, allDay: false }
      } else if (item) {
        // An all-day one: it lasts the default length once it's in the hours, the finger at its top.
        const length = latest.current.length
        made = { mode: 'move', item, key: keyOf(item), day: item.day, start: 0, end: length, length, grab: 0, col: down.col, allDay: true }
      } else {
        const start = Math.min(24 * 60 - SNAP, Math.floor(minuteAt(down.col, y) / SNAP) * SNAP)
        made = { mode: 'new', day: down.day, anchor: start, start, end: Math.min(24 * 60, start + latest.current.length), col: down.col }
      }
      show(made)
    }
    /** New: the far edge follows (down for a later end, up for an earlier start). Move: the block follows, across days too. */
    const follow = (x: number, y: number) => {
      if (!made) return
      if (made.mode === 'resize') {
        const m = Math.ceil(minuteAt(made.col, y) / SNAP) * SNAP
        made.end = Math.max(made.start + SNAP, Math.min(24 * 60, m))
      } else if (made.mode === 'move') {
        const col = columnAt(x) ?? made.col
        made.col = col
        made.day = col.dataset.day ?? made.day
        made.allDay = y < latest.current.hoursTop()
        const top = Math.round((minuteAt(col, y) - made.grab) / SNAP) * SNAP
        made.start = Math.max(0, Math.min(24 * 60 - made.length, top))
        made.end = made.start + made.length
      } else {
        const m = minuteAt(made.col, y)
        if (m >= made.anchor) {
          made.start = made.anchor
          made.end = Math.min(24 * 60, Math.max(made.anchor + SNAP, Math.ceil(m / SNAP) * SNAP))
        } else {
          made.start = Math.floor(m / SNAP) * SNAP
          made.end = made.anchor + SNAP
        }
      }
      show(made)
    }
    const finish = () => {
      clearTimeout(timer)
      const m = made
      down = null
      made = null
      if (!m) return setDraft(null)
      swallowClick = true
      setTimeout(() => (swallowClick = false), 600)
      if (m.mode === 'new') {
        setDraft(null)
        return latest.current.onNew({ day: m.day, start: m.start, end: m.end })
      }
      if (m.mode === 'resize') {
        if (m.end === m.was) return setDraft(null)
        return void latest.current.onMove(m.item, { day: m.day, start: m.start, end: m.end }).finally(() => setDraft(null))
      }
      const was = m.item
      const wasAllDay = was.time === null
      if (m.day === was.day && (m.allDay ? wasAllDay : !wasAllDay && m.start === minutesOf(was.time!))) return setDraft(null)
      // The block stays where it was dropped until the calendar has the note's new line.
      const to: Draft = m.allDay ? { day: m.day } : { day: m.day, start: m.start, end: wasAllDay || was.end ? m.end : undefined }
      void latest.current.onMove(was, to).finally(() => setDraft(null))
    }
    const cancel = () => {
      clearTimeout(timer)
      down = null
      made = null
      setDraft(null)
    }
    const press = (x: number, y: number, target: EventTarget | null, mouse: boolean) => {
      const t = target instanceof Element ? target : null
      const block = t?.closest<HTMLElement>('[data-move]')
      const item = block ? latest.current.itemAt(block.dataset.move ?? '') ?? null : null
      if (t?.closest('[data-tick]')) return false
      if (!item && t?.closest('a, button')) return false
      // Only a to-do moves from the all-day strip; a hold on its empty space adds one (useHold).
      if (!item && !t?.closest('[data-day]')) return false
      const col = columnAt(x)
      if (!col?.dataset.day) return false
      down = { x, y, day: col.dataset.day, col, item, resize: !!item && !!t?.closest('[data-resize]') }
      timer = setTimeout(() => {
        begin(y)
        if (mouse) return
        haptic()
        if (!navigator.vibrate) hapticOnRelease(x, y)
      }, HOLD_MS)
      return true
    }

    // Touch: hold, then drag. Once the block shows, the finger no longer scrolls the page.
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return cancel()
      press(e.touches[0].clientX, e.touches[0].clientY, e.target, false)
    }
    const onTouchMove = (e: TouchEvent) => {
      const t = e.touches[0]
      if (made) {
        e.preventDefault()
        follow(t.clientX, t.clientY)
      } else if (down && Math.hypot(t.clientX - down.x, t.clientY - down.y) > MOVE_PX) cancel()
    }
    const onTouchEnd = () => (made ? finish() : cancel())
    // No phone menu, link preview or text selection on a long press here.
    const onContextMenu = (e: Event) => {
      if (down || made) e.preventDefault()
    }

    // Mouse: press and drag, or hold. A click on a block (no drag) still opens it.
    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || !press(e.clientX, e.clientY, e.target, true)) return
      e.preventDefault()
      window.addEventListener('mousemove', onMouseMove)
      window.addEventListener('mouseup', onMouseUp, { once: true })
    }
    const onMouseMove = (e: MouseEvent) => {
      if (!down) return
      if (!made && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) {
        clearTimeout(timer)
        begin(down.y)
      }
      if (made) follow(e.clientX, e.clientY)
    }
    const onMouseUp = () => {
      window.removeEventListener('mousemove', onMouseMove)
      if (made) finish()
      else cancel()
    }
    const onClick = (e: MouseEvent) => {
      if (swallowClick) {
        e.preventDefault()
        e.stopPropagation()
      }
    }

    el.addEventListener('touchstart', onTouchStart, { passive: true })
    el.addEventListener('touchmove', onTouchMove, { passive: false })
    el.addEventListener('touchend', onTouchEnd)
    el.addEventListener('touchcancel', cancel)
    el.addEventListener('contextmenu', onContextMenu)
    el.addEventListener('mousedown', onMouseDown)
    el.addEventListener('click', onClick, true)
    return () => {
      clearTimeout(timer)
      el.removeEventListener('touchstart', onTouchStart)
      el.removeEventListener('touchmove', onTouchMove)
      el.removeEventListener('touchend', onTouchEnd)
      el.removeEventListener('touchcancel', cancel)
      el.removeEventListener('contextmenu', onContextMenu)
      el.removeEventListener('mousedown', onMouseDown)
      el.removeEventListener('click', onClick, true)
      window.removeEventListener('mousemove', onMouseMove)
    }
  }, [grid])

  return draft
}

// ── Swipe (finger or trackpad) for the period before or after, pinch for more or fewer days ───────────

const PERIOD_COMMIT = 0.25 // of the screen's width, or a flick
/** Let go with the fingers this much further apart (or closer by as much): one view step. */
const PINCH_COMMIT = Math.log(1.2)

/** How a pinch that zoomed left things: the new view comes in from there. */
type ZoomEntry = { dir: 'in' | 'out'; x: number; y: number }

/** The days follow the fingers, held back a little (much more where there's no view further). */
function pinchLook(r: number, can: boolean) {
  const l = Math.log(r)
  const scale = Math.exp(can ? l * 0.6 : Math.sign(l) * Math.min(Math.abs(l), 0.5) * 0.15)
  const fade = can ? Math.min(1, Math.abs(l) / PINCH_COMMIT) : 0
  return { scale, opacity: 1 - 0.45 * fade }
}

/** The new view after a zoom: on from the old one's motion (growing in, shrinking out) into place. */
function enterZoom(node: HTMLElement, z: ZoomEntry) {
  for (const a of node.getAnimations()) a.cancel()
  node.style.transform = ''
  node.style.opacity = ''
  node.style.willChange = ''
  if (prefersReducedMotion()) return
  node.style.transformOrigin = `${z.x}px ${z.y}px`
  node.animate([{ transform: `scale(${z.dir === 'in' ? 0.9 : 1.1})`, opacity: 0.35 }, { transform: 'none', opacity: 1 }], {
    duration: 260,
    easing: SWIPE_EASE,
  })
}

/**
 * On the calendar (phone): drag sideways and the days follow the finger, the days before or after
 * coming in beside them (they're loaded and drawn already: [data-strip]); let go past a quarter of
 * the screen, or flick, and they carry on into place and that period opens, with nothing to redraw.
 * 3 and 4 days move by whole days instead: the nearest day, or with a flick the next one that way. A swipe from the very edge is left to the tab swipe, a drag that started on a block
 * being made or moved (the grid prevents its moves) to the grid. Two fingers: pinch out for fewer
 * days, in for more, one step per pinch. On a computer, a trackpad pinch (⌘/Ctrl + scroll) does the
 * same; a two-finger swipe sideways moves the days as a finger does. Touch works at any width
 * (a touchscreen computer too).
 */
function usePeriodGestures(
  el: React.RefObject<HTMLDivElement | null>,
  opts: {
    step: (dir: 1 | -1) => Promise<unknown>
    /** Moves by `n` days (when byDays is set). */
    shift: (n: number) => Promise<unknown>
    /** Days on screen, when a swipe moves by days rather than whole periods (3 and 4 days). */
    byDays: number | null
    zoom: (dir: 'in' | 'out', focal: string | null) => Promise<unknown> | undefined
    preloadZoom: (focal: string | null) => void
    canZoom: (dir: 'in' | 'out') => boolean
    /** Set as a zoom goes: CalendarPage brings the new view in from it (enterZoom). */
    zoomIn: React.RefObject<ZoomEntry | null>
  },
) {
  const latest = useRef(opts)
  latest.current = opts
  useEffect(() => {
    const node = el.current
    if (!node) return
    type Drag = { x0: number; y0: number; on: boolean; dx: number; lastX: number; lastT: number; v: number }
    let drag: Drag | null = null
    type Pinch = { d0: number; r: number; x: number; y: number; focal: string | null; over: boolean }
    let pinch: Pinch | null = null
    let busy = false
    const reduce = () => prefersReducedMotion()
    const apart = (e: TouchEvent) =>
      Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY)
    // What slides: the days ([data-strip]: the hours views' strips, or the month or agenda with its
    // neighbours), by `translate`, which leaves their own transform (the strip's middle) as it is.
    const strips = () => [...node.querySelectorAll<HTMLElement>('[data-strip]')]
    const slide = (dx: number) => {
      for (const s of strips()) s.style.translate = `${dx}px`
    }
    const settle = (dx: number) => {
      for (const s of strips()) {
        for (const a of s.getAnimations()) a.cancel()
        s.style.translate = ''
        if (dx && !reduce()) s.animate([{ translate: `${dx}px` }, { translate: '0px' }], { duration: 240, easing: SWIPE_EASE })
      }
    }
    // Pinch: the whole of the days scales around the fingers as they move.
    const local = (x: number, y: number) => {
      const r = node.getBoundingClientRect()
      return { x: x - r.left, y: y - r.top }
    }
    /** The day under (x, y): a month's day, or a column of the hours (by x alone, over the headings). */
    const dayAt = (x: number, y: number) => {
      const cells = [...node.querySelectorAll<HTMLElement>('[data-day]')].map((c) => ({ c, r: c.getBoundingClientRect() }))
      const inX = cells.filter(({ r }) => x >= r.left && x < r.right)
      return (inX.find(({ r }) => y >= r.top && y < r.bottom) ?? inX[0])?.c.dataset.day ?? null
    }
    const look = (r: number, x: number, y: number) => {
      const dir = r >= 1 ? 'in' : 'out'
      const { scale, opacity } = pinchLook(r, latest.current.canZoom(dir))
      node.style.transformOrigin = `${x}px ${y}px`
      node.style.transform = `scale(${scale})`
      node.style.opacity = String(opacity)
    }
    const startPinch = (x: number, y: number) => {
      for (const a of node.getAnimations()) a.cancel()
      const at = local(x, y)
      const focal = dayAt(x, y)
      latest.current.preloadZoom(focal)
      node.style.willChange = 'transform, opacity'
      return { x: at.x, y: at.y, focal }
    }
    /** Back as it was, from wherever the fingers left it. */
    const springBack = () => {
      const from = { transform: node.style.transform || 'none', opacity: node.style.opacity || '1' }
      node.style.transform = ''
      node.style.opacity = ''
      node.style.willChange = ''
      if (!reduce() && from.transform !== 'none') node.animate([from, { transform: 'none', opacity: 1 }], { duration: 260, easing: SWIPE_EASE })
    }
    /** Let go (or a trackpad pinch went far enough): zoom if it went far enough that way. */
    const release = async (p: { r: number; x: number; y: number; focal: string | null }) => {
      const dir = p.r >= 1 ? 'in' : 'out'
      if (Math.abs(Math.log(p.r)) < PINCH_COMMIT || !latest.current.canZoom(dir)) return springBack()
      haptic()
      latest.current.zoomIn.current = { dir, x: p.x, y: p.y }
      busy = true
      try {
        await latest.current.zoom(dir, p.focal)
        await new Promise(requestAnimationFrame)
      } catch {}
      busy = false
      // Not taken by the new view (it failed, or nothing changed): back as it was.
      if (latest.current.zoomIn.current) {
        latest.current.zoomIn.current = null
        springBack()
      }
    }

    const onStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        if (drag?.on) settle(drag.dx)
        drag = null
        if (busy) return
        const [a, b] = [e.touches[0], e.touches[1]]
        pinch = { d0: apart(e), r: 1, over: false, ...startPinch((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2) }
        return
      }
      if (pinch) return
      pinch = null
      drag = null
      if (busy || e.touches.length !== 1) return
      const t = e.touches[0]
      if (t.clientX < TAB_EDGE_PX || t.clientX > window.innerWidth - TAB_EDGE_PX) return
      if (keepsDrag(e.target, true)) return
      drag = { x0: t.clientX, y0: t.clientY, on: false, dx: 0, lastX: t.clientX, lastT: e.timeStamp, v: 0 }
    }
    const onMove = (e: TouchEvent) => {
      if (pinch) {
        if (e.touches.length < 2 || !pinch.d0) return
        if (e.cancelable) e.preventDefault()
        pinch.r = apart(e) / pinch.d0
        if (reduce()) return
        look(pinch.r, pinch.x, pinch.y)
        // Far enough to zoom on letting go: a tick where it can.
        const over = Math.abs(Math.log(pinch.r)) >= PINCH_COMMIT && latest.current.canZoom(pinch.r >= 1 ? 'in' : 'out')
        if (over && !pinch.over) haptic()
        pinch.over = over
        return
      }
      const d = drag
      if (!d) return
      // The grid has the finger (a to-do being made, moved or stretched).
      if (e.defaultPrevented && !d.on) {
        drag = null
        return
      }
      const t = e.touches[0]
      const dx = t.clientX - d.x0
      const dy = t.clientY - d.y0
      if (!d.on) {
        const sideways = Math.abs(dx) >= 1.5 * Math.abs(dy)
        if (!sideways && (Math.abs(dy) > 10 || Math.abs(dx) > 10)) {
          drag = null
          return
        }
        // Undecided but sideways: keep iOS from starting a scroll that would take the touch.
        if (e.cancelable && sideways && dx !== 0) e.preventDefault()
        if (Math.abs(dx) < 10 || !sideways) return
        d.on = true
      }
      if (e.cancelable) e.preventDefault()
      trackSpeed(d, t.clientX, e.timeStamp)
      d.dx = dx
      slide(dx)
    }
    const onEnd = async (e: TouchEvent) => {
      if (pinch) {
        // One finger lifted is the end of the pinch; the other is ignored until it lifts too.
        if (pinch.d0 > 0) {
          const p = pinch
          pinch.d0 = 0
          void release(p)
        }
        if (e.touches.length === 0) pinch = null
        return
      }
      const d = drag
      drag = null
      if (!d?.on) return
      await carryOn(d.dx, Math.abs(d.v) > 0.4 && Math.sign(d.v) === Math.sign(d.dx), Math.abs(d.v))
    }
    /** Let go `dx` along: on to the next days or period, or back. `fast`: a flick that way. */
    const carryOn = async (dx: number, fast: boolean, speed: number) => {
      const d = { dx, v: speed }
      const w = window.innerWidth
      const all = strips()
      // The width the days slide in: the hours views' days, without the hours.
      const width = all[0]?.parentElement?.clientWidth ?? w
      const { byDays } = latest.current
      // By days: the nearest day, or with a flick the next whole one that way; at most the days
      // drawn beside these. By periods: past a quarter of the screen, or a flick, the next period.
      let days = 0
      if (byDays) {
        const dayW = width / byDays
        const raw = -d.dx / dayW
        days = fast ? Math.sign(raw) * Math.ceil(Math.abs(raw)) : Math.round(raw)
        days = Math.max(-byDays, Math.min(byDays, days))
        if (!days) return settle(d.dx)
      } else if (!(Math.abs(d.dx) > w * PERIOD_COMMIT || (fast && Math.abs(d.dx) > 20))) return settle(d.dx)
      const dir = d.dx < 0 ? 1 : -1 // left: what comes after; right: before
      busy = true
      try {
        // The days carry on until the new first day is where this one was, then that opens. Its
        // days are the ones already on screen, so nothing changes as it does; CalendarPage puts
        // the strips back then.
        const to = byDays ? (-days * width) / byDays : -dir * width
        const ms = Math.max(140, Math.min(300, Math.abs(to - d.dx) / Math.max(Math.abs(d.v), 1.2)))
        await Promise.all(
          all.map((s) =>
            s.animate([{ translate: `${d.dx}px` }, { translate: `${to}px` }], { duration: reduce() ? 0 : ms, easing: SWIPE_EASE, fill: 'forwards' })
              .finished.catch(() => {}),
          ),
        )
        // Didn't move on (an error): back where it was.
        await (byDays ? latest.current.shift(days) : latest.current.step(dir)).catch(() => settle(to))
      } finally {
        busy = false
      }
    }
    // A trackpad pinch arrives as a scroll with Ctrl held: the days follow it the same way; it
    // zooms once it has gone far enough, and goes back if it stops short.
    let wheel: { r: number; x: number; y: number; focal: string | null; done: boolean; idle: number } | null = null
    // A two-finger swipe sideways on a trackpad: the days follow it as they follow a finger, and
    // when it stops (its glide included) they carry on or go back, as when a finger lets go. A
    // scroll that starts up or down stays the page's until it stops.
    let side: { dx: number; axis: 'x' | 'y'; peak: number; lastT: number; idle: number } | null = null
    const onSideWheel = (e: WheelEvent) => {
      const px = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerWidth : 1
      const ddx = -e.deltaX * px
      if (!side) {
        if (busy || !ddx || Math.abs(e.deltaX) <= Math.abs(e.deltaY) || keepsDrag(e.target, true)) {
          if (!e.deltaY) return
          side = { dx: 0, axis: 'y', peak: 0, lastT: e.timeStamp, idle: 0 }
        } else side = { dx: 0, axis: 'x', peak: 0, lastT: e.timeStamp, idle: 0 }
      }
      const g = side
      clearTimeout(g.idle)
      g.idle = window.setTimeout(() => {
        if (side !== g) return
        side = null
        if (g.axis === 'x' && g.dx) void carryOn(g.dx, g.peak > 0.6 && Math.abs(g.dx) > 20, g.peak)
      }, 140)
      if (g.axis !== 'x') return
      e.preventDefault() // not the browser's Back or Forward
      if (busy) return
      const dt = e.timeStamp - g.lastT
      if (dt > 0 && Math.sign(ddx) === Math.sign(g.dx || ddx)) g.peak = Math.max(g.peak, Math.abs(ddx) / Math.max(dt, 8))
      g.lastT = e.timeStamp
      g.dx += ddx
      slide(g.dx)
    }
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return onSideWheel(e)
      e.preventDefault()
      if (busy) return
      if (!wheel) wheel = { r: 1, done: false, idle: 0, ...startPinch(e.clientX, e.clientY) }
      const w = wheel
      clearTimeout(w.idle)
      w.idle = window.setTimeout(() => {
        if (wheel === w) wheel = null
        if (!w.done) springBack()
      }, 200)
      if (w.done) return
      w.r *= Math.exp(-e.deltaY / 100)
      if (!reduce()) look(w.r, w.x, w.y)
      if (Math.abs(Math.log(w.r)) >= PINCH_COMMIT * 1.4 && latest.current.canZoom(w.r >= 1 ? 'in' : 'out')) {
        w.done = true
        void release(w)
      }
    }

    node.addEventListener('touchstart', onStart, { passive: true })
    node.addEventListener('touchmove', onMove, { passive: false })
    node.addEventListener('touchend', onEnd)
    node.addEventListener('touchcancel', onEnd)
    node.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      node.removeEventListener('touchstart', onStart)
      node.removeEventListener('touchmove', onMove)
      node.removeEventListener('touchend', onEnd)
      node.removeEventListener('touchcancel', onEnd)
      node.removeEventListener('wheel', onWheel)
    }
  }, [el])
}

/** A to-do's key on the grid: its note and line. */
const keyOf = (item: CalItem) => (item.ref ? `${item.ref.noteId}:${item.ref.line}` : '')

/**
 * Hold (a finger or the mouse) on an element, not on a link in it: `fn` runs, with a buzz, and
 * the click that follows is swallowed. Spread `hold(fn)` on the element.
 */
function useHold() {
  const state = useRef<{ timer?: ReturnType<typeof setTimeout>; x: number; y: number; fired: boolean }>({ x: 0, y: 0, fired: false })
  return (fn: () => void) => {
    const st = state.current
    const start = (x: number, y: number, target: EventTarget | null, touch: boolean) => {
      if (target instanceof Element && target.closest('a')) return
      clearTimeout(st.timer)
      st.x = x
      st.y = y
      st.fired = false
      st.timer = setTimeout(() => {
        st.fired = true
        if (touch) {
          haptic()
          if (!navigator.vibrate) hapticOnRelease(x, y)
        }
        fn()
      }, HOLD_MS)
    }
    const stop = () => clearTimeout(st.timer)
    const move = (x: number, y: number) => {
      if (Math.hypot(x - st.x, y - st.y) > MOVE_PX) clearTimeout(st.timer)
    }
    return {
      onTouchStart: (e: React.TouchEvent) => start(e.touches[0].clientX, e.touches[0].clientY, e.target, true),
      onTouchMove: (e: React.TouchEvent) => move(e.touches[0].clientX, e.touches[0].clientY),
      onTouchEnd: stop,
      onTouchCancel: stop,
      onMouseDown: (e: React.MouseEvent) => e.button === 0 && start(e.clientX, e.clientY, e.target, false),
      onMouseMove: (e: React.MouseEvent) => move(e.clientX, e.clientY),
      onMouseUp: stop,
      onMouseLeave: stop,
      onContextMenu: (e: React.MouseEvent) => st.fired && e.preventDefault(),
      onClickCapture: (e: React.MouseEvent) => {
        if (!st.fired) return
        st.fired = false
        e.preventDefault()
        e.stopPropagation()
      },
      style: { WebkitTouchCallout: 'none', WebkitUserSelect: 'none', userSelect: 'none' } as React.CSSProperties,
    }
  }
}

// ── Adding a to-do ──────────────────────────────────────────────────────────────────────

const toMin = (v: string) => {
  const m = /^(\d{2}):(\d{2})$/.exec(v)
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}

/**
 * "New to-do · Fri 18 Dec, 14:00–15:00": the words go at the end of today's note as
 * `14:00-15:00 words 📅 2026-12-18` (no times for an all-day one), so the to-do shows in that
 * timeframe here and on the To-do page. The times can be changed, or dropped (All day). Undo in
 * the toast, as on /todo.
 */
function AddTodoDialog({ draft, today, length, onClose }: { draft: Draft | null; today: string; length: number; onClose: () => void }) {
  const router = useRouter()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [allDay, setAllDay] = useState(true)
  const [from, setFrom] = useState('09:00')
  const [to, setTo] = useState('10:00')
  // Unticking All day: a timeframe of the default length from 09:00, or from now on today.
  const untick = (checked: boolean) => {
    setAllDay(checked)
    if (checked || shown.current?.start != null) return
    const now = new Date()
    const start = shown.current?.day === today ? Math.min(23 * 60, Math.ceil((now.getHours() * 60 + now.getMinutes()) / SNAP) * SNAP) : 9 * 60
    setFrom(hhmm(start))
    setTo(hhmm(Math.min(start + length, 24 * 60 - 1)))
  }
  // A new draft sets the fields; the last one stays shown while the dialog closes.
  const shown = useRef<Draft | null>(null)
  if (draft && draft !== shown.current) {
    shown.current = draft
    const timed = draft.start != null
    if (allDay === timed) setAllDay(!timed)
    if (timed) {
      if (from !== hhmm(draft.start!)) setFrom(hhmm(draft.start!))
      const end = hhmm(Math.min(draft.end ?? draft.start! + length, 24 * 60 - 1))
      if (to !== end) setTo(end)
    }
  }
  const day = shown.current?.day ?? today
  const d = parseDay(day)
  const rel = dayLabel(day, today)
  const when = rel ?? `${DAY_SHORT[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]}`
  const start = toMin(from)
  const end = toMin(to)
  const badTimes = !allDay && (start === null || end === null || end <= start)

  const save = async () => {
    const t = text.trim()
    if (!t || !draft || busy || badTimes) return
    setBusy(true)
    const r = await addTodoOn({ data: { text: t, day, start: allDay ? null : start, end: allDay ? null : end } }).catch(() => null)
    setBusy(false)
    if (!r) return toast.error("Couldn't add it to today's note")
    setText('')
    onClose()
    await router.invalidate()
    toast(`To-do for ${rel ? when.toLowerCase() : when}${allDay ? '' : `, ${from}–${to}`}`, {
      icon: '✅',
      action: {
        label: 'Undo',
        onClick: async () => {
          const u = await undoCapture({ data: { id: r.noteId, line: r.raw } }).catch(() => null)
          router.invalidate()
          if (!u?.ok) toast('It was changed since, so it stays')
        },
      },
    })
  }

  return (
    <Dialog open={draft !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent variant="top" className="gap-3 sm:max-w-md">
        <DialogTitle className="pr-10">New to-do</DialogTitle>
        <DialogDescription className="sr-only">Added to today's note, due in this timeframe.</DialogDescription>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <input
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="What needs doing?"
            aria-label="To-do"
            enterKeyHint="done"
            className="w-full rounded-lg border bg-card px-3 py-2 text-[16px] outline-none focus:ring-2 focus:ring-ring/40"
          />
          <div className="flex items-center gap-2 text-sm">
            <span className="font-medium">{when}</span>
            <label className="ml-auto flex items-center gap-1.5 text-muted-foreground">
              <input type="checkbox" checked={allDay} onChange={(e) => untick(e.target.checked)} className="size-4 accent-primary" />
              All day
            </label>
          </div>
          {!allDay && (
            <div className="flex items-center gap-2 text-sm">
              <input
                type="time"
                step={SNAP * 60}
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                aria-label="From"
                className="min-w-0 flex-1 rounded-md border bg-card px-2 py-1 text-[16px] tabular-nums"
              />
              <span className="text-muted-foreground">–</span>
              <input
                type="time"
                step={SNAP * 60}
                value={to}
                onChange={(e) => setTo(e.target.value)}
                aria-label="Until"
                className="min-w-0 flex-1 rounded-md border bg-card px-2 py-1 text-[16px] tabular-nums"
                />
            </div>
          )}
          {badTimes && <p className="text-xs text-destructive">It has to end after it starts.</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!text.trim() || busy || badTimes}>
              Add
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
