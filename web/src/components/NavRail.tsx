// Nocha's top-level places: a rail down the left on a computer, a tab bar along the
// bottom on a phone. One list for both: which, and in what order, is set in Settings → Appearance.
// Home is the side panel (the Journal, the notes' pages, then the channels); the Journal, Projects, Agents, Calendar,
// To-do, Read later and Search are pages of their own. The logo's menu (NochaMenu) is this Nocha's settings and
// Help; what's yours is in your emoji's (ProfileMenu: the rail's foot, the phone's band). Settings shows its own sections
// in the side panel on a computer.
import { ConnectionStatus } from '#/components/ConnectionStatus'
import { Link, useNavigate } from '@tanstack/react-router'
import { useEffect, useRef } from 'react'
import { ArrowUpDown, CheckCheck, Search } from 'lucide-react'
import { HomeMark } from '#/components/HomeMark'
import { AgentsMark } from '#/components/place-marks'
import { JournalMark } from '#/components/JournalMark'
import { ProjectMark } from '#/components/ProjectMark'
import { TodayMark } from '#/components/TodayMark'
import { TodoMark } from '#/components/TodoMark'
import { CaptureButton } from '#/components/CaptureButton'
import { ProfileMenu } from '#/components/ProfileMenu'
import { PageMenu } from '#/components/RowMenu'
import { markAll } from '#/lib/mark-all'
import { withoutThread } from '#/lib/channel-link'
import { isTabPage, tabLink, tabPath } from '#/lib/page-transition'
import type { TabPath } from '#/lib/settings'
import { TAB_AGAIN } from '#/lib/tab-again'
import { prefersReducedMotion } from '#/lib/viewport'
import { cn } from '#/lib/utils'
import { goKey } from '#/lib/go-keys'
import { useParts } from '#/styles'

export type Section = 'home' | 'settings'

/** What the side panel shows: Settings' sections on /settings, the channels and notes everywhere else. */
export const sectionOf = (pathname: string): Section => (pathname === '/settings' || pathname.startsWith('/settings/') ? 'settings' : 'home')

/** The phone's tab pages: the bar shows on these, and moving between them doesn't slide. */
export { isTabPage }

type Counts = { unread: number; todo: number; later: number }

type Place = {
  to: TabPath
  name: string
  icon: React.ReactNode | ((className: string) => React.ReactNode)
  /** Its sign is a word that says its name: no name under it. */
  word?: true
  count: (c: Counts) => number
  /** Its pages besides its own (and a thread open over it): lit there too. */
  under?: string
}

const PLACES: Record<TabPath, Place> = {
  '/': {
    to: '/',
    name: 'Home',
    icon: <HomeMark />,
    count: (c) => c.unread,
  },
  '/channels/journal': { to: '/channels/journal', name: 'Journal', icon: <JournalMark />, count: () => 0 },
  '/projects': { to: '/projects', name: 'Projects', icon: <ProjectMark />, count: () => 0, under: '/projects/' },
  '/agents': { to: '/agents', name: 'Agents', icon: <AgentsMark />, count: () => 0 },
  '/calendar': { to: '/calendar', name: 'Calendar', icon: (className) => <TodayMark navIcon={className} />, count: () => 0 },
  '/todo': { to: '/todo', name: 'To-do', icon: <TodoMark />, count: (c) => c.todo },
  '/later': { to: '/later', name: 'Read later', icon: '#later', word: true, count: (c) => c.later },
  '/search': { to: '/search', name: 'Search', icon: <Search />, count: () => 0 },
}

/** Which place is lit: the page's own, or else Home, for every page opened from it (channels, notes, threads, reminders). */
function placeAt(pathname: string, order: readonly TabPath[]): TabPath | undefined {
  const at = withoutThread(tabPath(pathname))
  const own = placesIn(order).find((p) => p.to === at || (p.under && at.startsWith(p.under)))
  return own?.to ?? (sectionOf(at) === 'home' && at !== '/help' ? '/' : undefined)
}

/** The places in the order Settings → Appearance put them. */
const placesIn = (order: readonly TabPath[]) => order.map((p) => PLACES[p])

/** A click that opens the link here, not in a new tab or window. */
const plainClick = (e: React.MouseEvent) => !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0

/**
 * The place already on screen, tapped again (as iOS does): scroll back to the top, without
 * reloading it or losing what's in its address (the search, the calendar's view). At the top
 * already: the place's own next step, sent as TAB_AGAIN (Calendar: today).
 * The Journal goes to today at once: its top is its oldest days. Search goes to its box at once, ready to type.
 */
function tapAgain(e: React.MouseEvent, place: Place, pathname: string) {
  if (tabPath(pathname) !== place.to || !plainClick(e)) return
  e.preventDefault()
  // The side panel and the pane each scroll on their own.
  const scrollers = [document.getElementById('pane'), document.querySelector('[data-home-panel]')]
  if (place.to === '/search') {
    scrollers[0]?.scrollTo({ top: 0 })
    const box = document.querySelector<HTMLInputElement>('#pane [data-search-box]')
    // Focused by a swipe here, iOS shows no keyboard, and focusing it again does nothing: so afresh.
    box?.blur()
    box?.focus()
    box?.select()
    return
  }
  const up = place.to === '/channels/journal' ? [] : scrollers.filter((el): el is Element => !!el && el.scrollTop > 0)
  if (up.length) {
    const behavior = prefersReducedMotion() ? 'auto' : 'smooth'
    for (const el of up) el.scrollTo({ top: 0, behavior })
    return
  }
  window.dispatchEvent(new CustomEvent<TabPath>(TAB_AGAIN, { detail: place.to }))
}

/** A count in the corner. The unread colour only for unread (Home); open to-dos and articles are a quiet grey. */
function Dot({ n, unread, className }: { n: number; unread: boolean; className?: string }) {
  const ui = useParts()
  if (n <= 0) return null
  return (
    <span className={cn(ui.count, unread ? ui.countUnread : ui.countQuiet, className)}>
      {n > 99 ? '99+' : n}
    </span>
  )
}

const label = (p: Place, n: number) => (n ? `${p.name}, ${n}` : p.name)

/**
 * The places, as links with their counts: the rail's (`rail`: with a tooltip) or the tab bar's. Each has a menu, on a
 * right-click or a long-press.
 * Read later is its tag, #later, as it's typed in the Journal: a # alone would be the tags.
 */
function PlaceLinks({
  pathname,
  counts,
  order,
  item,
  icon,
  dot,
  rail = false,
}: {
  pathname: string
  counts: Counts
  order: readonly TabPath[]
  item: string
  icon: string
  dot: string
  rail?: boolean
}) {
  const lit = placeAt(pathname, order)
  const navigate = useNavigate()
  const reorder = {
    label: 'Reorder tabs',
    icon: <ArrowUpDown />,
    onSelect: () => void navigate({ to: '/settings/{-$section}', params: { section: 'appearance' }, hash: 'tab-bar' }),
  }
  // iOS only raises the keyboard for a focus made in the tap itself: this takes it until Search's box is up.
  const keyboard = useRef<HTMLInputElement>(null)
  const places = placesIn(order).map((p) => {
    const n = p.count(counts)
    const link = (ref: React.RefObject<HTMLAnchorElement | null>, menuOpen: boolean) => (
      <Link
        ref={ref}
        data-menu={menuOpen ? '' : undefined}
        {...tabLink(p.to)}
        data-go={goKey(p.to)}
        title={rail ? label(p, n) : undefined}
        aria-label={label(p, n)}
        aria-current={p.to === lit ? 'page' : undefined}
        onClick={(e) => {
          tapAgain(e, p, pathname)
          if (p.to === '/search' && !e.defaultPrevented && plainClick(e)) keyboard.current?.focus({ preventScroll: true })
        }}
        className={item}
      >
        {typeof p.icon === 'function' ? p.icon(icon) : (
          <>
            <span className={cn(icon, p.word && (rail ? 'w-[50px] text-[13px]' : 'text-sm'))}>
              {p.icon}
              <Dot n={n} unread={p.to === '/'} className={dot} />
            </span>
            {/* A word has its place to itself, in the middle of it. */}
            {!p.word && p.name}
          </>
        )}
      </Link>
    )
    return (
      <PageMenu key={p.to} title={p.name} actions={[...(p.to === '/' && n > 0 ? [{ label: 'Mark all read', icon: <CheckCheck />, onSelect: () => void markAll('home') }] : []), reorder]}>
        {link}
      </PageMenu>
    )
  })
  return (
    <>
      {places}
      <input ref={keyboard} aria-hidden tabIndex={-1} className="pointer-events-none fixed top-0 left-0 size-px opacity-0" />
    </>
  )
}

/** Computer: the rail down the left (a deeper shade of the panel's colour). */
export function Rail({ pathname, counts, order }: { pathname: string; counts: Counts; order: readonly TabPath[] }) {
  const ui = useParts()
  return (
    <nav
      aria-label="Places"
      className={cn('sidebar-band', ui.rail)}
      // Inline: the .sidebar-band rule in the style's CSS would win over a utility class.
      style={{ backgroundColor: ui.railBackground }}
    >
      <PlaceLinks pathname={pathname} counts={counts} order={order} item={ui.railItem} icon={ui.railItemIcon} dot="-top-1.5 -right-2" rail />
      <div className="mt-auto flex flex-col items-center gap-1.5">
        <CaptureButton compose className={ui.railAdd} />
        <ProfileMenu rail className="mt-2" />
      </div>
    </nav>
  )
}

/** Phone: you (ProfileMenu), in the header band of the home screens (this Nocha's menu: the logo, NochaMenu). */
export function BandIcons() {
  return (
    <div className="flex items-center gap-1.5 md:hidden">
      <ProfileMenu />
    </div>
  )
}

/** Phone: the tab bar along the bottom of the tab pages, and the + (a note, spoken or typed) floating above it. */
export function TabBar({ pathname, counts, order }: { pathname: string; counts: Counts; order: readonly TabPath[] }) {
  const ui = useParts()
  const bar = useRef<HTMLElement>(null)
  const add = useRef<HTMLDivElement>(null)
  const shown = isTabPage(pathname)
  // A drag that starts on the bar or the + doesn't scroll the page under them. touch-action: none
  // (styles.css) says so; iOS Safari doesn't always honour it on a bar over the page, so also here.
  useEffect(() => {
    if (!shown) return
    const stop = (e: TouchEvent) => e.cancelable && e.preventDefault()
    const els = [bar.current, add.current].filter((el): el is HTMLElement => !!el)
    for (const el of els) el.addEventListener('touchmove', stop, { passive: false })
    return () => {
      for (const el of els) el.removeEventListener('touchmove', stop)
    }
  }, [shown])
  if (!shown) return null
  return (
    <>
      <div ref={add} data-no-swipe className="tab-add absolute right-4 bottom-[calc(env(safe-area-inset-bottom)+var(--tab-bar)+0.75rem)] z-40 md:hidden">
        <ConnectionStatus place="add" />
        <CaptureButton compose floating />
      </div>
      <nav
        ref={bar}
        aria-label="Places"
        className={cn('tab-bar sidebar-band', ui.tabBar)}
        style={{ backgroundColor: ui.railBackground }}
      >
        <PlaceLinks pathname={pathname} counts={counts} order={order} item={ui.tabItem} icon={ui.tabItemIcon} dot="-top-1.5 -right-1.5 z-10" />
      </nav>
    </>
  )
}
