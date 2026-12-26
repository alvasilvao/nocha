import { Link, useRouter } from '@tanstack/react-router'
import { ChevronLeft } from 'lucide-react'
import { useCanStepBack } from '#/hooks/use-can-step-back'
import { goBack, isTabPage, useShownPathname } from '#/lib/page-transition'
import { cn } from '#/lib/utils'
import { useParts } from '#/styles'

/**
 * The ‹ arrow, on every width: Back, the one rule (lib/page-transition.ts), so it and the edge swipe
 * always agree: Nocha page you came from, or else Home. On a wide screen it only shows when there
 * is a page to step back to (Home's list is already on screen there); on a phone a tab page (To-do,
 * Read later) is a top level, with no arrow. A plain link to Home still, for a new tab or a long-press.
 */
export function BackLink({ label, className, tab = false, steady = false }: { label: string; className?: string; tab?: boolean; steady?: boolean }) {
  const router = useRouter()
  const canStepBack = useCanStepBack()
  if (tab && !canStepBack) return null
  return (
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
        tab ? 'hidden md:grid' : canStepBack ? 'grid' : steady ? 'grid md:invisible' : 'grid md:hidden',
        className,
      )}
    >
      <ChevronLeft className="size-5" />
    </Link>
  )
}

/**
 * Sticky header of the right pane: one bar of fixed height, the title (the style's paneHeader, paneTitle).
 * The ‹ arrow is Back (BackLink).
 * Its height is --pane-header (styles.css), so the day pills below can stick right under it.
 * `steady`: the arrow's place is kept while there's nothing to go back to, so the title doesn't move once there is.
 */
export function PaneHeader({ title, icon, children, steady = false }: { title: React.ReactNode; icon?: React.ReactNode; children?: React.ReactNode; steady?: boolean }) {
  // A tab page (To-do, Read later) is reached from the tab bar on a phone: no way back, it's a top level.
  const tab = isTabPage(useShownPathname())
  const ui = useParts()
  return (
    <header className={ui.paneHeader}>
      <BackLink label="Back" tab={tab} className="-ml-1" steady={steady} />
      {icon}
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
 * "Today", "Yesterday", ...: a pill on a line. Put it first in a day's own box
 * (position: relative): the pill sticks under the header while that day scrolls by, and leaves with
 * it; the line stays where the day starts.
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
