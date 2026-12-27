// Nocha's top-level places: a rail down the left on a computer, a tab bar along the
// bottom on a phone. One list for both, in the order set in Settings → Appearance.
// Home is the side panel (the Journal, the notes' pages, then the channels); Agents, Calendar,
// To-do, Read later and Search are pages of their own. The logo's menu (NochaMenu) is this Nocha's settings and
// Help; what's yours is in your emoji's (ProfileMenu: the rail's foot, the phone's band). Settings shows its own sections
// in the side panel on a computer.
import { Link, useLoaderData } from '@tanstack/react-router'
import { useEffect, useRef } from 'react'
import { Bell, BookOpen, Bot, CalendarDays, CheckCheck, House, ListTodo, Search } from 'lucide-react'
import { CaptureButton } from '#/components/CaptureButton'
import type { MenuAction } from '#/components/MessageMenu'
import { ProfileMenu } from '#/components/ProfileMenu'
import { PageMenu } from '#/components/RowMenu'
import { markAll } from '#/lib/mark-all'
import { failed, savedOffline } from '#/lib/notice'
import { enqueue } from '#/lib/outbox'
import { withoutThread } from '#/lib/channel-link'
import { isTabPage, useShownPathname, tabLink } from '#/lib/page-transition'
import type { TabPath } from '#/lib/settings'
import { TAB_AGAIN } from '#/lib/tab-again'
import { prefersReducedMotion } from '#/lib/viewport'
import { cn } from '#/lib/utils'
import { pagePath } from '#/lib/calendar-link'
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
  icon: React.ReactNode
  count: (c: Counts) => number
  /** Lit while this is shown (Home covers every page opened from it: channels, notes, threads). */
  on: (pathname: string) => boolean
}

const PLACES: Record<TabPath, Place> = {
  '/': {
    to: '/',
    name: 'Home',
    icon: <House />,
    count: (c) => c.unread,
    on: (p) => sectionOf(p) === 'home' && !['/todo', '/later', '/agents', '/calendar', '/search', '/notifications', '/help'].includes(withoutThread(p)),
  },
  '/agents': { to: '/agents', name: 'Agents', icon: <Bot />, count: () => 0, on: (p) => withoutThread(p) === '/agents' },
  '/calendar': { to: '/calendar', name: 'Calendar', icon: <CalendarDays />, count: () => 0, on: (p) => p === '/calendar' },
  '/todo': { to: '/todo', name: 'To-do', icon: <ListTodo />, count: (c) => c.todo, on: (p) => p === '/todo' },
  '/later': { to: '/later', name: 'Read later', icon: <BookOpen />, count: (c) => c.later, on: (p) => p === '/later' },
  '/search': { to: '/search', name: 'Search', icon: <Search />, count: () => 0, on: (p) => p === '/search' },
}

/** The places in the order Settings → Appearance put them. */
const placesIn = (order: readonly TabPath[]) => order.map((p) => PLACES[p])

/**
 * The place already on screen, tapped again (as iOS does): scroll back to the top, without
 * reloading it or losing what's in its address (the search, the calendar's view). At the top
 * already: the place's own next step, sent as TAB_AGAIN (Calendar: today; Search: the box).
 */
function tapAgain(e: React.MouseEvent, place: Place, pathname: string) {
  if (pagePath(pathname) !== place.to || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
  e.preventDefault()
  // The side panel and the pane each scroll on their own.
  const scrollers = [document.getElementById('pane'), document.querySelector('[data-home-panel]')]
  const up = scrollers.filter((el): el is Element => !!el && el.scrollTop > 0)
  if (up.length) {
    const behavior = prefersReducedMotion() ? 'auto' : 'smooth'
    for (const el of up) el.scrollTo({ top: 0, behavior })
    return
  }
  if (place.to === '/search') {
    const box = document.querySelector<HTMLInputElement>('#pane [data-search-box]')
    box?.focus()
    box?.select()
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
 * The places, as links with their counts: the rail's (`rail`: with a tooltip, and a menu on a right-click) or the tab bar's.
 * Read later is "Later" in both, to fit.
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
  return placesIn(order).map((p) => {
    const n = p.count(counts)
    const link = (ref?: React.RefObject<HTMLAnchorElement | null>, menuOpen = false) => (
      <Link
        key={p.to}
        ref={ref}
        data-menu={menuOpen ? '' : undefined}
        {...tabLink(p.to)}
        data-go={goKey(p.to)}
        title={rail ? label(p, n) : undefined}
        aria-label={label(p, n)}
        aria-current={p.on(pagePath(pathname)) ? 'page' : undefined}
        onClick={(e) => tapAgain(e, p, pathname)}
        className={item}
      >
        <span className={icon}>
          {p.icon}
          <Dot n={n} unread={p.to === '/'} className={dot} />
        </span>
        {p.name === 'Read later' ? 'Later' : p.name}
      </Link>
    )
    if (!rail) return link()
    return (
      <PageMenu key={p.to} title={p.name} actions={p.to === '/' && n > 0 ? [{ label: 'Mark all read', icon: <CheckCheck />, onSelect: () => void markAll('posts') }] : []}>
        {link}
      </PageMenu>
    )
  })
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
        <BellIcon />
        <CaptureButton compose className={ui.railAdd} />
        <ProfileMenu rail className="mt-2" />
      </div>
    </nav>
  )
}

function RailIcon({ to, name, icon, dot = false, actions }: { to: '/notifications'; name: string; icon: React.ReactNode; dot?: boolean; actions: MenuAction[] }) {
  const ui = useParts()
  const pathname = useShownPathname()
  return (
    <PageMenu title={name} actions={actions}>
      {(ref, menuOpen) => (
        <Link
          ref={ref}
          data-menu={menuOpen ? '' : undefined}
          to={to}
          data-go={goKey(to)}
          // Already there: back to the top, as a place tapped again.
          onClick={(e) => {
            if (pathname !== to || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
            e.preventDefault()
            document.getElementById('pane')?.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
          }}
          title={name}
          aria-label={name}
          className={cn(ui.railIcon, 'relative')}
        >
          {icon}
          {dot && <span aria-hidden className="absolute top-1.5 right-1.5 size-2 rounded-full bg-primary ring-2 ring-background" />}
        </Link>
      )}
    </PageMenu>
  )
}

const readNotifications = async () => {
  try {
    if ((await enqueue({ kind: 'notifications-read', ids: 'all', read: true })) === 'queued') savedOffline('Marked read on this device')
  } catch (e) {
    failed(e, "Couldn't update the notifications")
  }
}

/** Notifications: what Nocha sent (to-do alerts, reminders); a dot while some came since the page was opened. */
function BellIcon() {
  const n = useLoaderData({ from: '__root__', select: (d) => d.notifications ?? 0 })
  return <RailIcon to="/notifications" name={n ? `Notifications, ${n} new` : 'Notifications'} icon={<Bell />} dot={n > 0} actions={n > 0 ? [{ label: 'Mark all read', icon: <CheckCheck />, onSelect: () => void readNotifications() }] : []} />
}

/** Phone: Notifications and you (ProfileMenu), in the header band of the home screens (this Nocha's menu: the logo, NochaMenu). */
export function BandIcons() {
  return (
    <div className="flex items-center gap-1.5 md:hidden">
      <BellIcon />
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
        <CaptureButton compose floating />
      </div>
      <nav
        ref={bar}
        aria-label="Places"
        className={cn('tab-bar sidebar-band', ui.tabBar)}
        style={{ backgroundColor: ui.railBackground }}
      >
        <PlaceLinks pathname={pathname} counts={counts} order={order} item={ui.tabItem} icon={ui.tabItemIcon} dot="-top-1.5 -right-3" />
      </nav>
    </>
  )
}
