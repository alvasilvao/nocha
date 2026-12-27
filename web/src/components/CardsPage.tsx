import { useRouter } from '@tanstack/react-router'
import { useEffect, useRef } from 'react'
import { Undo2 } from 'lucide-react'
import { PaneHeader } from '#/components/PaneHeader'
import { Button } from '#/components/ui/button'
import { cn } from '#/lib/utils'

/**
 * A page that goes through cards one at a time (Catch up, New in notes): its header, the card, and
 * the buttons that move on. Only the card scrolls, on a phone too: with the page scrolling under a
 * fixed bar, iOS could leave the header and the bar behind, floating in the middle of the text.
 * `at`: which card it is; each starts at its top.
 */
export function CardsPage({ title, extra, at, startAt = 0, onUndo, bar, actions, children }: {
  title: string
  /** At the header's right: how far along, and Mark all. */
  extra?: React.ReactNode
  at: number
  /** How far down the card starts: where it was left, when coming back to it. */
  startAt?: number
  /** Back to the card before, as it was (none yet: the button is there, off, so the others don't move). */
  onUndo?: () => void
  /** Above the buttons: a reply box. */
  bar?: React.ReactNode
  /** The buttons along the bottom, after Undo. */
  actions: React.ReactNode
  children: React.ReactNode
}) {
  const router = useRouter()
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

  return (
    <div className="flex h-dvh flex-col md:h-full">
      <div className="shrink-0">
        <PaneHeader title={title}>{extra}</PaneHeader>
      </div>
      {/* The header is outside: the day pills stick to the top of this box. */}
      <div key={at} ref={scroller} data-cards-scroll className="pane-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain pb-6 [--pane-header:0px]">
        {children}
      </div>
      {bar && <div className="relative z-10 shrink-0 border-t bg-background px-4 pt-3">{bar}</div>}
      <div className={cn('flex shrink-0 gap-2.5 bg-background px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)]', !bar && 'border-t')}>
        <Button variant="outline" size="icon-lg" aria-label="Undo" title="Undo" disabled={!onUndo} onClick={onUndo}>
          <Undo2 />
        </Button>
        {actions}
      </div>
    </div>
  )
}
