import { ConnectionStatus } from '#/components/ConnectionStatus'
import { useRouter } from '@tanstack/react-router'
import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useRef } from 'react'
import { Check, X } from 'lucide-react'
import { Button } from '#/components/ui/button'
import { useCardSwipe } from '#/hooks/use-card-swipe'
import { goBack } from '#/lib/page-transition'
import { cn } from '#/lib/utils'

/** On the panel's colour, in light mode too. */
const onPanel = 'text-white/80 hover:bg-white/10 hover:text-white dark:hover:bg-white/10'
const MARK = 'bg-[oklch(0.5_0.12_158)] text-white'
const KEEP = 'bg-[oklch(0.42_0.02_270)] text-white'

/** How many cards behind the front one are built already, so the next is there at once: two, for quick taps. */
const AHEAD = 2

/** A card's parts. */
export type CardParts = {
  /** Its name. */
  head: React.ReactNode
  body: React.ReactNode
  /** Along its bottom: a reply box. */
  bar?: React.ReactNode
}

/**
 * A page that goes through cards one at a time (Catch up, New in notes), as a stack on the side panel's
 * colour: how many are left, the card with its name in the middle, and the buttons that move on, which a
 * swipe does too: right marks it, left keeps it. Only the card scrolls, on a phone too: with the page
 * scrolling under a fixed bar, iOS could leave the header and the bar behind, floating in the middle of
 * the text. `at`: which card it is; each starts at its top. The next ones are built behind it, once it
 * shows, and stay as they are when they come to the front: their text, pictures and reply box are there.
 */
export function CardsPage<C>({ cards, at, card: partsOf, startAt = 0, onUndo, keep, mark, foot }: {
  cards: C[]
  at: number
  /** What's on a card. Called for the ones behind too, which can't be pressed. */
  card: (c: C) => CardParts
  /** How far down the card starts: where it was left, when coming back to it. */
  startAt?: number
  /** Back to the card before, as it was (none yet: the button is there, off). */
  onUndo?: () => void
  /** On to the next: this one as it is, or marked. */
  keep: { label: string; go: () => void }
  mark: { label: string; go: () => void }
  /** Under the buttons: the way past the cards. */
  foot?: React.ReactNode
}) {
  const left = cards.length - at // this one too
  // Deferred: the front card never waits for those behind it, on opening or moving on.
  const built = useDeferredValue(at + AHEAD, at)
  const shown = cards.slice(at, Math.max(at, Math.min(built, at + AHEAD)) + 1)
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
  useLayoutEffect(() => {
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

  return (
    <div className="flex h-dvh flex-col overflow-clip bg-(--panel) md:h-full">
      <header className="grid h-(--pane-header) shrink-0 grid-cols-[1fr_auto_1fr] items-center px-3 pt-[env(safe-area-inset-top)] text-white md:px-5">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="icon-sm" aria-label="Close" title="Close" className={cn(onPanel, 'justify-self-start')} onClick={close}>
            <X className="size-5" />
          </Button>
          <ConnectionStatus place="header" />
        </div>
        <h2 className="text-base font-title tabular-nums" aria-live="polite">
          {left} left
        </h2>
        <Button variant="ghost" size="sm" className={cn(onPanel, 'justify-self-end')} disabled={!onUndo} onClick={onUndo}>
          Undo
        </Button>
      </header>
      <div className="relative isolate mx-3 mt-1 min-h-0 flex-1 md:mx-auto md:w-full md:max-w-[46rem]">
        {left > 2 && <div aria-hidden className="absolute inset-0 origin-bottom -rotate-2 rounded-2xl bg-background opacity-40" />}
        {left > 1 && <div aria-hidden className="absolute inset-0 origin-bottom -rotate-1 rounded-2xl bg-background brightness-90" />}
        {/* In their order, the front one first and over the others by z-index: a card moved in the page would lose its scroll. */}
        {shown.map((c, n) => {
          const { head, body, bar } = partsOf(c)
          const front = n === 0
          return (
            <div
              key={at + n}
              ref={front ? card : undefined}
              data-no-swipe-back
              aria-hidden={!front || undefined}
              inert={!front}
              className={cn(
                'absolute inset-0 flex flex-col overflow-hidden rounded-2xl bg-background',
                // The swipe reveals the next card in its final position. Only the decorative layers tilt.
                n < 2 ? 'will-change-transform' : 'invisible',
                front ? 'z-[2] shadow-lg shadow-black/25' : 'z-[1]',
              )}
            >
              <div className="flex min-h-14 shrink-0 flex-col items-center justify-center border-b px-4 py-2 text-center">{head}</div>
              {/* The card's name is outside: the day pills stick to the top of this box. */}
              <div ref={front ? scroller : undefined} data-cards-scroll className="pane-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain pb-6 [--pane-header:0px]">
                {body}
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
          )
        })}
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

/** After the last card, until the list is here: the panel's colour stays, with no flash of an empty page. */
export const CardsDone = () => <div aria-hidden className="h-dvh bg-(--panel) md:h-full" />

/** The button under the buttons. */
export const CardsFoot = (props: { onClick: () => void; children: React.ReactNode }) => <Button variant="ghost" size="sm" className={cn(onPanel, 'font-normal')} {...props} />
