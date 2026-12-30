import { useRouter } from '@tanstack/react-router'
import { useCallback, useEffect, useRef } from 'react'
import { Check, X } from 'lucide-react'
import { Button } from '#/components/ui/button'
import { useCardSwipe } from '#/hooks/use-card-swipe'
import { goBack } from '#/lib/page-transition'
import { cn } from '#/lib/utils'

/** On the panel's colour, in light mode too. */
const onPanel = 'text-white/80 hover:bg-white/10 hover:text-white dark:hover:bg-white/10'
const MARK = 'bg-[oklch(0.5_0.12_158)] text-white'
const KEEP = 'bg-[oklch(0.42_0.02_270)] text-white'

/**
 * A page that goes through cards one at a time (Catch up, New in notes), as a stack on the side panel's
 * colour: how many are left, the card with its name in the middle, and the buttons that move on, which a
 * swipe does too: right marks it, left keeps it. Only the card scrolls, on a phone too: with the page
 * scrolling under a fixed bar, iOS could leave the header and the bar behind, floating in the middle of
 * the text. `at`: which card it is; each starts at its top.
 */
export function CardsPage({ at, left, startAt = 0, head, nextHead, onUndo, bar, keep, mark, foot, children }: {
  at: number
  /** How many cards are left, this one too. */
  left: number
  /** How far down the card starts: where it was left, when coming back to it. */
  startAt?: number
  /** The card's name, and the next one's, which shows as this one goes. */
  head: React.ReactNode
  nextHead?: React.ReactNode
  /** Back to the card before, as it was (none yet: the button is there, off). */
  onUndo?: () => void
  /** Along the card's bottom: a reply box. */
  bar?: React.ReactNode
  /** On to the next: this one as it is, or marked. */
  keep: { label: string; go: () => void }
  mark: { label: string; go: () => void }
  /** Under the buttons: the way past the cards. */
  foot?: React.ReactNode
  children: React.ReactNode
}) {
  const router = useRouter()
  const close = useCallback(() => goBack(router, 'arrow'), [router])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.repeat || e.isComposing || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return
      const target = e.target
      if (target instanceof HTMLElement && (target.isContentEditable || target.matches('input, textarea, select'))) return
      if (document.querySelector('[role="dialog"], [role="menu"]') || new URLSearchParams(router.history.location.search).has('side')) return
      e.preventDefault()
      close()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [close, router])

  const card = useRef<HTMLDivElement>(null)
  const send = useCardSwipe(card, at, (side) => (side === 'right' ? mark : keep).go())
  const scroller = useRef<HTMLDivElement>(null)
  // The router's scroll restoration runs on 'onRendered', also when the page's data is loaded again
  // (a mark sent, a live update): it puts back how far down I'd read the last card. This runs after it,
  // and puts back where this one is.
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    window.scrollTo(0, 0)
    el.scrollTop = startAt
    let y = el.scrollTop
    const onScroll = () => {
      y = el.scrollTop
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    const unsub = router.subscribe('onRendered', () => {
      window.scrollTo(0, 0)
      if (el.scrollTop !== y) el.scrollTop = y
    })
    return () => {
      unsub()
      el.removeEventListener('scroll', onScroll)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- startAt is where this card starts, read as it's shown
  }, [at, router])

  const top = 'flex min-h-14 shrink-0 flex-col items-center justify-center border-b px-4 py-2 text-center'
  return (
    <div className="flex h-dvh flex-col overflow-clip bg-(--panel) md:h-full">
      <header className="grid h-(--pane-header) shrink-0 grid-cols-[1fr_auto_1fr] items-center px-3 pt-[env(safe-area-inset-top)] text-white md:px-5">
        <Button variant="ghost" size="icon-sm" aria-label="Close" title="Close" className={cn(onPanel, 'justify-self-start')} onClick={close}>
          <X className="size-5" />
        </Button>
        <h2 className="text-base font-title tabular-nums" aria-live="polite">
          {left} left
        </h2>
        <Button variant="ghost" size="sm" className={cn(onPanel, 'justify-self-end')} disabled={!onUndo} onClick={onUndo}>
          Undo
        </Button>
      </header>
      <div className="relative mx-3 mt-1 min-h-0 flex-1 md:mx-auto md:w-full md:max-w-[46rem]">
        {left > 2 && <div aria-hidden className="absolute inset-0 origin-bottom -rotate-2 rounded-2xl bg-background opacity-40" />}
        {left > 1 && (
          <div aria-hidden inert className="absolute inset-0 origin-bottom -rotate-1 overflow-hidden rounded-2xl bg-background brightness-90">
            <div className={top}>{nextHead}</div>
          </div>
        )}
        <div key={at} ref={card} data-no-swipe-back className="relative flex h-full flex-col overflow-hidden rounded-2xl bg-background shadow-lg shadow-black/25 will-change-transform">
          <div className={top}>{head}</div>
          {/* The card's name is outside: the day pills stick to the top of this box. */}
          <div ref={scroller} data-cards-scroll className="pane-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain pb-6 [--pane-header:0px]">
            {children}
          </div>
          {bar && <div className="relative z-10 shrink-0 border-t bg-background px-4 py-3">{bar}</div>}
          {/* What letting go does, over the card as it's swiped (hooks/use-card-swipe.ts). */}
          <Sign side="right" className={MARK}>
            <span className="grid size-12 place-items-center rounded-full bg-white text-[oklch(0.5_0.12_158)]">
              <Check className="size-7" strokeWidth={3} />
            </span>
            {mark.label}
          </Sign>
          <Sign side="left" className={KEEP}>
            {keep.label}
          </Sign>
        </div>
      </div>
      <div className={cn('shrink-0 px-3 pt-4 md:mx-auto md:w-full md:max-w-[46rem] md:px-0', foot ? 'pb-[calc(var(--safe-bottom)+0.25rem)]' : 'pb-[calc(var(--safe-bottom)+0.75rem)]')}>
        <div className="flex gap-2.5">
          <Button size="lg" className="h-12 flex-1 rounded-xl bg-white font-bold text-black hover:bg-white/90" onClick={() => send('left')}>
            {keep.label}
          </Button>
          <Button size="lg" className={cn(MARK, 'h-12 flex-1 rounded-xl font-bold hover:bg-[oklch(0.46_0.12_158)]')} onClick={() => send('right')}>
            {mark.label}
          </Button>
        </div>
        {foot && <div className="mt-1 flex justify-center">{foot}</div>}
      </div>
    </div>
  )
}

const Sign = ({ side, className, children }: { side: 'left' | 'right'; className: string; children: React.ReactNode }) => (
  <div aria-hidden data-swipe-side={side} className={cn('pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 text-2xl font-title opacity-0', className)}>
    {children}
  </div>
)

/** A card's name, in the middle: its icon and name, and a line under. */
export const CardHead = ({ icon, name, children }: { icon: string; name: React.ReactNode; children: React.ReactNode }) => (
  <>
    <div className="flex max-w-full items-center gap-1.5 text-base/6 font-title">
      <span aria-hidden>{icon}</span>
      <span className="truncate">{name}</span>
    </div>
    <div suppressHydrationWarning className="line-clamp-2 text-[13px]/5 text-muted-foreground">
      {children}
    </div>
  </>
)

/** The button under the buttons. */
export const CardsFoot = (props: { onClick: () => void; children: React.ReactNode }) => <Button variant="ghost" size="sm" className={cn(onPanel, 'font-normal')} {...props} />
