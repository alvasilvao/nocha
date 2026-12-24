// One thing on the calendar, opened in place (?open=<id> on /calendar), as a thread opens in its
// channel: phone, the whole screen over the calendar (‹ or a swipe right closes it, back where it
// was); a mid-size screen, a sheet on the right; wide, a pane right of the calendar.
// A to-do opens smaller: on a phone a sheet from the bottom over the calendar (swipe it down, or tap
// the calendar, to close), and anywhere first as what it is (when, its notification, its note), with
// its editor (TodoEditor, as on To-do and in notes) a tap away. A post or reminder shows its text; a
// daily note the whole note, to read and write in (as in the note pane beside a page); a scheduled
// run when it comes again.
// Opening and closing: routes/calendar.{-$view}.{-$date}.tsx.
// Its details: components/calendar/ (TodoDetail, NoteDetail, item-details).
import { ChevronLeft, ExternalLink, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { NoteDetail } from '#/components/calendar/NoteDetail'
import { TodoDetail } from '#/components/calendar/TodoDetail'
import { EventDetail, JobDetail, PostDetail } from '#/components/calendar/item-details'
import { OpenLink } from '#/components/calendar/item-parts'
import { useDragDown, useSlideIn } from '#/components/calendar/use-item-panel'
import { Button } from '#/components/ui/button'
import type { CalItem } from '#/functions/calendar'
import { useSwipeToClose } from '#/hooks/use-swipe-to-close'
import { longDay } from '#/lib/calendar'
import { hm } from '#/lib/dates'
import { SWIPE_EASE } from '#/lib/swipe'
import { cn } from '#/lib/utils'
import { isNarrow, prefersReducedMotion } from '#/lib/viewport'

const KIND_LABEL: Record<CalItem['kind'], string> = {
  note: 'Daily note',
  todo: 'To-do',
  reminder: 'Reminder',
  post: 'Post',
  job: 'Scheduled run',
  event: 'Event',
}

export function CalendarItem({
  item,
  items,
  onClose,
  onShowDay,
}: {
  /** The thing open; undefined when it isn't on the days loaded any more (moved, deleted). */
  item: CalItem | undefined
  /** Everything loaded: a scheduled run lists the job's next runs from these. */
  items: CalItem[]
  onClose: () => void
  /** A to-do moved to another day here: the calendar goes there, so it stays in sight. */
  onShowDay: (day: string) => void
}) {
  const box = useRef<HTMLElement>(null)
  const top = useRef<HTMLElement>(null)
  const noBox = useRef<HTMLElement>(null)
  // A to-do: a sheet from the bottom on a phone (what it was when opened, so a delete doesn't flip it).
  const [sheet] = useState(() => item?.kind === 'todo')
  useSlideIn(box, sheet)
  // Closing on a phone slides it away first.
  const closing = useRef(false)
  const close = async () => {
    if (closing.current) return
    closing.current = true
    const node = box.current
    if (node && isNarrow() && !prefersReducedMotion())
      await node
        .animate([{ transform: node.style.transform || 'none' }, { transform: sheet ? 'translateY(100%)' : 'translateX(100%)' }], {
          duration: 240,
          easing: SWIPE_EASE,
          fill: 'forwards',
        })
        .finished.catch(() => {})
    onClose()
  }
  // A page swipes right to close; a sheet is dragged down by its top.
  useSwipeToClose(sheet ? noBox : box, onClose)
  useDragDown(sheet ? top : noBox, box, () => void close())
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (e.key === 'Escape' && !(t && /^(INPUT|TEXTAREA)$/.test(t.tagName))) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <>
      {sheet && (
        // Phone: the calendar shows dimmed above the sheet; a tap there closes it.
        <div aria-hidden className="fixed inset-0 z-50 bg-black/30 animate-in fade-in-0 md:hidden" onClick={() => void close()} />
      )}
      <aside
        ref={box}
        data-no-swipe
        data-swipe-close
        aria-label={item ? KIND_LABEL[item.kind] : 'Calendar item'}
        className={cn(
          'bg-background',
          'max-lg:fixed max-lg:z-50 max-lg:overflow-y-auto max-lg:overscroll-contain',
          // Phone: the whole screen, over the tab bar; a to-do a sheet from the bottom, as tall as it needs.
          sheet
            ? 'max-md:inset-x-0 max-md:bottom-0 max-md:max-h-[85dvh] max-md:rounded-t-2xl max-md:shadow-[0_-8px_30px_rgb(0_0_0/0.15)]'
            : 'max-md:inset-0',
          // Mid-size: a sheet on the right.
          'md:max-lg:inset-y-0 md:max-lg:right-0 md:max-lg:w-[420px] md:max-lg:border-l md:max-lg:shadow-2xl',
          // Wide: a pane beside the calendar.
          'lg:h-full lg:overflow-y-auto lg:border-l',
        )}
      >
        {sheet && (
          <div
            ref={top as React.RefObject<HTMLDivElement>}
            className="sticky top-0 z-10 flex touch-none justify-center bg-background pt-2.5 pb-1 md:hidden"
          >
            <div className="h-1 w-10 rounded-full bg-muted-foreground/30" />
          </div>
        )}
        <header
          className={cn(
            'sticky top-0 z-10 flex h-(--pane-header) items-center gap-1 border-b bg-background/90 px-2 pt-[env(safe-area-inset-top)] backdrop-blur-md',
            sheet && 'max-md:hidden',
          )}
        >
          <Button variant="ghost" size="sm" className="gap-0.5 px-1.5 md:hidden" onClick={() => void close()}>
            <ChevronLeft className="size-5" />
            Calendar
          </Button>
          <span className="hidden px-2 text-sm font-bold md:inline">{item ? KIND_LABEL[item.kind] : ''}</span>
          <Button variant="ghost" size="icon-sm" className="ml-auto hidden md:inline-flex" aria-label="Close" title="Close (Esc)" onClick={onClose}>
            <X />
          </Button>
        </header>
        <div
          className={cn(
            'space-y-5 px-4 pt-4 pb-[calc(env(safe-area-inset-bottom)+2rem)]',
            sheet && 'max-md:pt-1 max-md:pb-[calc(env(safe-area-inset-bottom)+1rem)]',
          )}
        >
          {!item ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              It's not on these days any more.{' '}
              <button type="button" className="text-primary hover:underline" onClick={onClose}>
                Back
              </button>
            </p>
          ) : item.kind === 'todo' ? (
            <TodoDetail key={item.id} item={item} onShowDay={onShowDay} onGone={onClose} />
          ) : item.id.startsWith('rn:') ? (
            <>
              <h3 className="text-lg leading-snug font-semibold">{item.title}</h3>
              <p className="text-sm text-muted-foreground">
                ⏰ Reminder · {longDay(item.day)}, <span className="tabular-nums">{item.time !== null ? hm(new Date(item.time)) : ''}</span>
              </p>
              <OpenLink href={item.href!}>
                <ExternalLink className="size-3.5" />
                Open the note
              </OpenLink>
            </>
          ) : item.kind === 'reminder' || item.kind === 'post' ? (
            <PostDetail key={item.id} item={item} />
          ) : item.kind === 'note' ? (
            <NoteDetail key={item.id} item={item} onClose={onClose} />
          ) : item.kind === 'event' ? (
            <EventDetail item={item} />
          ) : (
            <JobDetail item={item} items={items} />
          )}
        </div>
      </aside>
    </>
  )
}
