// A to-do beside the page, on a computer: one opened from Reminders (routes/reminders.tsx), as ?side=todo:<line>:<note>
// (lib/todo-side.ts). The same details as on Calendar: tick it, edit it, delete it, open its note (here too, ‹ steps back).
// "Show in Calendar" is its day there; ✕ or Esc closes it. The root layout (routes/__root.tsx) loads it.
import { useRouter } from '@tanstack/react-router'
import { CalendarDays } from 'lucide-react'
import { SideHeader } from '#/components/NoteSidePane'
import { TodoDetail } from '#/components/calendar/TodoDetail'
import { Button } from '#/components/ui/button'
import type { CalItem } from '#/functions/calendar'
import { useEscCloses } from '#/hooks/use-esc-closes'
import { SIDE_PANE_ATTR } from '#/hooks/use-open-note'
import { calendarHref } from '#/lib/calendar-link'
import { closeSide, moveSide } from '#/lib/note-list'
import { todoSide } from '#/lib/todo-side'

export function TodoSide({ item, away }: { item: CalItem | null; away?: boolean }) {
  const router = useRouter()
  const close = () => closeSide(router)
  useEscCloses()
  const full = item?.day && (
    <Button size="sm" variant="ghost" onClick={() => router.history.push(calendarHref({ view: 'day', date: item.day }, item.id))} className="text-muted-foreground">
      <CalendarDays className="size-3.5" /> Show in Calendar
    </Button>
  )
  return (
    <aside
      {...{ [SIDE_PANE_ATTR]: '' }}
      aria-label="To-do beside the page"
      className="split-scroll hidden min-h-0 flex-col border-l [--pane-header:var(--page-head)] lg:col-start-2 lg:flex lg:h-full lg:overflow-y-auto"
    >
      <SideHeader title="To-do" onClose={close} full={full} />
      {item ? (
        <div className="px-5 pt-4 pb-8">
          <TodoDetail item={item} onGone={close} onLine={(line) => moveSide(router, todoSide(item.ref!.noteId, line))} />
        </div>
      ) : (
        <p className="px-5 py-10 text-center text-sm text-muted-foreground">
          {away ? 'This to-do isn’t saved on this device yet. It opens once Nocha answers.' : 'It’s no longer in your notes, or its line moved.'}
        </p>
      )}
    </aside>
  )
}
