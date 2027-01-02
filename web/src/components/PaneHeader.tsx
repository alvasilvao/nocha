import { ConnectionStatus } from '#/components/ConnectionStatus'
import { Link, useRouter } from '@tanstack/react-router'
import { ChevronLeft } from 'lucide-react'
import { useLayoutEffect, useRef } from 'react'
import { HomeButton } from '#/components/HomeButton'
import { useCanStepBack } from '#/hooks/use-can-step-back'
import { DAY_START_PX, dayRead } from '#/lib/day-read'
import { goBack, isTabPage, useShownPathname } from '#/lib/page-transition'
import { cn } from '#/lib/utils'
import { useParts } from '#/styles'

/**
 * The ‹ arrow, on every width: Back, the one rule (lib/page-transition.ts), so it and the edge swipe
 * always agree: Nocha page you came from, or else Home. On a wide screen it only shows when there
 * is a page to step back to (Home's list is already on screen there); on a phone a tab page (To-do,
 * Read later) is a top level, with no arrow; the other pages have Home left of it (HomeButton).
 * A plain link to Home still, for a new tab or a long-press.
 */
export function BackLink({ label, className, tab = false, steady = false }: { label: string; className?: string; tab?: boolean; steady?: boolean }) {
  const router = useRouter()
  const canStepBack = useCanStepBack()
  return (
    <>
      {!tab && <HomeButton />}
      <Link
        to="/"
        aria-label={label}
        title="Back"
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
          e.preventDefault()
          goBack(router, 'arrow')
        }}
        className={cn(
          'size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground',
          tab ? cn('hidden md:grid', !canStepBack && 'md:invisible') : canStepBack ? 'grid' : steady ? 'grid md:invisible' : 'grid md:hidden',
          className,
        )}
      >
        <ChevronLeft className="size-5" />
      </Link>
      {!tab && <ConnectionStatus place="header" />}
    </>
  )
}

/**
 * Sticky header of the right pane: one bar of fixed height, the title (the style's paneHeader, paneTitle).
 * The ‹ arrow is Back (BackLink).
 * `icon`: a line icon, the one the side panel, the rail or the menu has for the page.
 * Its height is --pane-header (styles.css), so the day pills below can stick right under it.
 * `at`: the page it's for, when that isn't the one on screen yet (components/PageShell.tsx).
 * On a computer the arrow's place is kept while there's nothing to go back to, so every page's title starts at the same place.
 */
export function PaneHeader({ title, icon, at, children }: { title: React.ReactNode; icon?: React.ReactNode; at?: string; children?: React.ReactNode }) {
  // A tab page (To-do, Read later) is reached from the tab bar on a phone: no way back, it's a top level.
  const shown = useShownPathname()
  const tab = isTabPage(at ?? shown)
  const ui = useParts()
  return (
    <header className={ui.paneHeader}>
      <BackLink label="Back" tab={tab} className="-ml-1" steady />
      {icon && <span className="shrink-0 text-muted-foreground [&_svg]:size-5">{icon}</span>}
      <h2 className={ui.paneTitle}>{title}</h2>
      {children && <div className="ml-auto flex items-center gap-2">{children}</div>}
    </header>
  )
}

/** Centred note for empty states. */
export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="px-4 py-12 text-center text-sm text-muted-foreground">{children}</p>
}

/**
 * "Today", "Yesterday", ...: a pill on a line, where the day starts. Put it first in a day's own box
 * (position: relative). It scrolls away with it, covering nothing: the header says the day then (HeaderDay).
 */
export function DayDivider({ day }: { day: string }) {
  const ui = useParts()
  return (
    <>
      <span aria-hidden className={ui.dayLine} />
      <div className={ui.dayPillBox}>
        <span className={ui.dayPill}>{day}</span>
      </div>
    </>
  )
}

/**
 * In a page's header: the day being read, once its start has gone under the header. The days are the
 * page's boxes with a data-day.
 */
export function HeaderDay() {
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    const header = el?.closest('header')
    if (!el || !header) return
    let frame = 0
    const look = () => {
      frame = 0
      const day = dayRead(header, DAY_START_PX)
      if (el.textContent !== day) el.textContent = day
    }
    const soon = () => (frame ||= requestAnimationFrame(look))
    soon()
    // Whatever scrolls the page (the window, the pane, a column in it): caught on its way down.
    window.addEventListener('scroll', soon, { capture: true, passive: true })
    return () => {
      window.removeEventListener('scroll', soon, true)
      cancelAnimationFrame(frame)
    }
  }, [])
  // Its text is put there by hand, not by React: the page the server sent has it before the app starts (LAND in
  // components/ChannelRoute.tsx), and it stays.
  return (
    <span
      ref={ref}
      aria-hidden
      data-header-day=""
      suppressHydrationWarning
      dangerouslySetInnerHTML={NOTHING}
      className="ml-1.5 min-w-0 truncate text-[13px] font-normal text-muted-foreground"
    />
  )
}
const NOTHING = { __html: '' }

/** Where unread messages start: a line with "New" at its end (in red). */
export function NewDivider() {
  const ui = useParts()
  return (
    <div className="relative mx-5 my-1 flex items-center" role="separator" aria-label="New messages">
      <span className={ui.newLine} />
      <span className={ui.newLabel}>New</span>
    </div>
  )
}
