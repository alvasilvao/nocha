import { Link, createFileRoute, useNavigate, useRouter } from '@tanstack/react-router'
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { AddTodoDialog } from '#/components/calendar/AddTodoDialog'
import { AgendaView } from '#/components/calendar/AgendaView'
import { CalendarMenu } from '#/components/calendar/CalendarMenu'
import type { Draft } from '#/components/calendar/gestures'
import { MonthView } from '#/components/calendar/MonthView'
import { enterZoom, usePeriodGestures } from '#/components/calendar/period-gestures'
import type { ZoomEntry } from '#/components/calendar/period-gestures'
import { TimeGrid } from '#/components/calendar/TimeGrid'
import { CalendarItem } from '#/components/CalendarItem'
import { IconTile } from '#/components/IconTile'
import { PaneHeader } from '#/components/PaneHeader'
import { Button } from '#/components/ui/button'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger } from '#/components/ui/dropdown-menu'
import { getCalendar, moveTodo } from '#/functions/calendar'
import type { CalItem, CalKind } from '#/functions/calendar'
import { openNochaLink } from '#/hooks/use-open-note'
import { addDays, AGENDA_DAYS, DAY_NAMES, DAY_SHORT, DEFAULT_LENGTH, hhmm, isView, KINDS, LENGTHS, MON, mondayOf, monthOf, MONTHS, parseDay, rangeOf, readPrefs, stepOf, titleOf, VIEWS, WEEKDAYS, writePrefs, zoomOf } from '#/lib/calendar'
import type { View } from '#/lib/calendar'
import { calendarLink, calendarPlace } from '#/lib/calendar-link'
import { weekOf, ymd } from '#/lib/dates'
import { closeOverlay, openOverlay } from '#/lib/overlay'
import { useTabAgain } from '#/lib/tab-again'
import { cn } from '#/lib/utils'

// What Nocha already knows, on a calendar as Google's: daily notes, dated to-dos (📅 YYYY-MM-DD),
// reminders, posts that came in and runs to come. Views: a day, 3 or 4 days, a week (hours down the
// side), the month, and an agenda. The view and what's shown are remembered on this device.
// Long-pressing an empty spot in a day's hours (drag to stretch it; with a mouse, click and drag)
// adds a to-do for that timeframe, as Google's new event; a long-press in the all-day strip or on a
// month's day, its +, or C adds one for the day. A tap opens a thing in place (?open=, as a thread
// opens in its channel: components/CalendarItem.tsx). Phone: swipe sideways for the period before or
// after (from the very edge: the tab beside, as on other tabs); pinch to show more or fewer days
// (the days follow the fingers; let go past a little way and it zooms, on the day under them).
// A right-click on a thing has its menu (components/calendar/CalendarMenu.tsx), and a long-press in a list of a day.
// Outside calendars' events (Settings → Calendar) show in their colours, read-only.
//
// This file: the page, its header and shortcuts. The views, gestures and Add are in components/calendar/,
// the dates and what's remembered in lib/calendar.ts.

/** Where to go on it: another view, another day (its address: lib/calendar-link.ts). */
type Place = { view?: View; date?: string }


export const Route = createFileRoute('/calendar/{-$view}/{-$date}')({
  validateSearch: (s: Record<string, unknown>): { open?: string } => (typeof s.open === 'string' && s.open ? { open: s.open } : {}),
  // The period on screen and the ones either side, so a swipe shows them as it goes (usePeriodGestures).
  loader: ({ params }) => {
    const { view = 'week', date } = calendarPlace(params)
    const anchor = parseDay(date ?? ymd(new Date()))
    const before = rangeOf(view, stepOf(view, anchor, -1))
    const after = rangeOf(view, stepOf(view, anchor, 1))
    return getCalendar({ data: { from: ymd(before.from), to: ymd(addDays(after.from, after.days - 1)) } })
  },
  head: () => ({ meta: [{ title: 'Calendar · Nocha' }] }),
  component: CalendarPage,
})

// ── Page ────────────────────────────────────────────────────────────────────────────────

function CalendarPage() {
  const { items, calendars, now: loadedAt } = Route.useLoaderData()
  const { open: openId } = Route.useSearch()
  const place = calendarPlace(Route.useParams())
  const navigate = useNavigate()
  const today = ymd(new Date(loadedAt))
  const view = place.view ?? 'week'
  const anchor = parseDay(place.date ?? today)
  const { from, days } = rangeOf(view, anchor)
  const router = useRouter()

  const [hidden, setHidden] = useState<CalKind[]>([])
  const [hiddenCalendars, setHiddenCalendars] = useState<string[]>([])
  const [length, setLength] = useState(DEFAULT_LENGTH)
  // The view last used here, when the link didn't say (the rail's Calendar icon).
  useEffect(() => {
    const p = readPrefs()
    setHidden(p.hidden)
    setHiddenCalendars(p.hiddenCalendars)
    setLength(p.length)
    if (!place.view && p.view !== 'week') void navigate({ ...calendarLink({ ...place, view: p.view }), search: (s) => s, replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on opening: after that the view is the link's
  }, [])

  const go = (s: Place) => {
    if (s.view) writePrefs({ view: s.view })
    // Changing view keeps the date being looked at, as Google does; what's open stays open.
    const date = 'date' in s ? s.date : place.date
    return navigate({ ...calendarLink({ view: s.view ?? view, date: date === today ? undefined : date }), search: { open: openId }, replace: true })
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
  const toggleCalendar = (id: string) => {
    const next = hiddenCalendars.includes(id) ? hiddenCalendars.filter((x) => x !== id) : [...hiddenCalendars, id]
    setHiddenCalendars(next)
    writePrefs({ hiddenCalendars: next })
  }
  const step = (dir: 1 | -1) => go({ date: ymd(stepOf(view, anchor, dir)) })
  /** Pinch or ⌘-scroll: one step towards more days (out) or fewer (in), around `focal` (the day under the fingers). */
  const zoomTarget = (dir: 'in' | 'out', focal: string | null): Place | null => {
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
      const date = to.date ?? place.date
      void router.preloadRoute(calendarLink({ view: to.view, date: date === today ? undefined : date })).catch(() => {})
    }
  }

  // ?open=<id>: one thing open beside the calendar (over it on a phone), by the rule for what opens
  // over a page (lib/overlay.ts): Back (and the swipe) closes it, and so does closing.
  const openItem = (id: string) => {
    if (id === openId) return
    openOverlay(router, router.buildLocation({ ...calendarLink(place), search: { open: id } }).href, { open: !!openId })
  }
  const closeItem = () => closeOverlay(router, router.buildLocation({ ...calendarLink(place), search: {} }).href)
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
  useShortcuts({ go, step, goToday, add: () => addOn(place.date ?? today), jump: () => setJumping(true) })

  const byDay = new Map<string, CalItem[]>()
  for (const it of items) {
    if (hidden.includes(it.kind) || (it.calendar && hiddenCalendars.includes(it.calendar))) continue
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
          <Button variant="ghost" size="sm" className={cn('px-2', showsToday && place.date === undefined && 'text-muted-foreground')} onClick={() => void goToday()}>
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
            calendars={calendars}
            hiddenCalendars={hiddenCalendars}
            onToggleCalendar={toggleCalendar}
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
      <CalendarMenu items={items} onOpen={openItem}>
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
      </CalendarMenu>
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
  calendars,
  hiddenCalendars,
  onToggleCalendar,
  onLength,
}: {
  view: View
  hidden: CalKind[]
  length: number
  onView: (v: View) => void
  onToggle: (k: CalKind) => void
  calendars: { id: string; name: string; color: string }[]
  hiddenCalendars: string[]
  onToggleCalendar: (id: string) => void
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
        {/* Events: a row for each outside calendar, not one for them all. */}
        {KINDS.filter((k) => k.kind !== 'event').map((k) => (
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
        {calendars.map((c) => (
          <DropdownMenuCheckboxItem
            key={c.id}
            checked={!hiddenCalendars.includes(c.id)}
            onCheckedChange={() => onToggleCalendar(c.id)}
            onSelect={(e) => e.preventDefault()}
          >
            <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: c.color }} />
            <span className="truncate">{c.name}</span>
          </DropdownMenuCheckboxItem>
        ))}
        <DropdownMenuItem asChild>
          <Link to="/settings/{-$section}" params={{ section: 'calendar' }}>
            {calendars.length ? 'Manage calendars' : 'Add your calendar…'}
          </Link>
        </DropdownMenuItem>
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
  go: (s: Place) => unknown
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
 * links (and links inside a to-do's text) open without reloading the app: a message in a text beside, the rest in place.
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
    const href = nocha.getAttribute('href') ?? '/'
    if (nocha.hasAttribute('data-internal')) void openNochaLink(router, href, e)
    else router.history.push(href)
  }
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
