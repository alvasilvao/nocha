import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { Calendar, ChartNoAxesColumn, ChevronLeft, ChevronRight, Copy, FileX, MessageSquare, SquareCheck } from 'lucide-react'
import { ActivityGrid } from '#/components/ActivityGrid'
import { NotesBody, RowGroup, RowsNote } from '#/components/NotesPage'
import { Empty, PaneHeader } from '#/components/PaneHeader'
import { PageMenu, RowMenu } from '#/components/RowMenu'
import { SmallTabs } from '#/components/SmallTabs'
import { useAllNotes } from '#/components/note-actions'
import { NoteRow, noteRow } from '#/components/note-rows'
import { Button } from '#/components/ui/button'
import { getActivity } from '#/functions/activity'
import { SHOWS, count, dayPlus, factsOf } from '#/lib/activity'
import type { DayActivity, Show } from '#/lib/activity'
import { copy } from '#/lib/copy'
import { longDay } from '#/lib/dates'
import { noteLink } from '#/lib/note-place'
import { dayLabel } from '#/lib/todo-fields'
import { cn } from '#/lib/utils'

// What I did, day by day (from my menu): a year of squares, and under it one day's facts and what's behind them. No
// streaks and no scores: an empty day is only empty. What counts: server/activity.server.ts.
export const Route = createFileRoute('/activity/{-$day}')({
  validateSearch: (s: Record<string, unknown>): { show?: 'notes' | 'messages' } => (s.show === 'notes' || s.show === 'messages' ? { show: s.show } : {}),
  loader: ({ params }) => getActivity({ data: params.day }),
  head: () => ({ meta: [{ title: 'Activity · Nocha' }] }),
  component: ActivityPage,
})

function ActivityPage() {
  const { today, days, since, day: d } = Route.useLoaderData()
  const { show = 'all' } = Route.useSearch()
  const navigate = useNavigate()
  const go = (day: string) => void navigate({ to: '/activity/{-$day}', params: { day: day === today ? undefined : day }, search: (s) => ({ side: s.side, show: show === 'all' ? undefined : show }), replace: true, resetScroll: false })
  return (
    <div>
      <PaneHeader steady title="Activity" icon={<ChartNoAxesColumn className="size-5 shrink-0 text-muted-foreground" />}>
        <SmallTabs
          label="Show"
          tabs={SHOWS}
          value={show}
          onPick={(t) => void navigate({ to: '.', search: (s) => ({ ...s, show: t === 'all' ? undefined : t }), state: true, replace: true, resetScroll: false })}
        />
      </PaneHeader>
      <NotesBody>
        <ActivityGrid days={days} today={today} day={d.day} show={show} />
        <div className="mt-6 flex items-center gap-1 px-2">
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-semibold">{d.day === today ? 'Today' : longDay(d.day)}</h2>
            <p className="text-sm text-muted-foreground">
              {[factsOf(days.find((x) => x.day === d.day) ?? countsOf(d), show), ...more(d, show)].join(' · ')}
            </p>
          </div>
          <Button asChild size="icon-sm" variant="ghost">
            <Link to="/calendar/{-$view}/{-$date}" params={{ view: 'day', date: d.day }} title="This day in Calendar" aria-label="This day in Calendar">
              <Calendar />
            </Link>
          </Button>
          <Button size="icon-sm" variant="ghost" title="Day before" aria-label="Day before" onClick={() => go(dayPlus(d.day, -1))}>
            <ChevronLeft />
          </Button>
          <Button size="icon-sm" variant="ghost" title="Day after" aria-label="Day after" disabled={d.day >= today} onClick={() => go(dayPlus(d.day, 1))}>
            <ChevronRight />
          </Button>
        </div>
        <Day d={d} show={show} />
        {show !== 'messages' && d.notes.some((n) => n.words === null) && (
          <RowsNote>{since ? `Words in notes are counted from ${dayLabel(since, today)}.` : 'Words in notes are counted from now on.'} Before that, only which notes you changed is known.</RowsNote>
        )}
      </NotesBody>
    </div>
  )
}

/** A day before the year shown has no square, but has its facts. */
const countsOf = (d: DayActivity) => ({
  day: d.day,
  notes: d.notes.length,
  noteWords: d.notes.reduce((n, x) => n + (x.words ?? 0), 0),
  messages: d.messages.length,
  messageWords: d.messages.reduce((n, x) => n + x.words, 0),
  todos: d.todos.length,
})

/** Said apart from the words written: those pasted, and how long I dictated (its words are among the written). */
function more(d: DayActivity, show: Show) {
  const pasted = [...(show === 'messages' ? [] : d.notes), ...(show === 'notes' ? [] : d.messages)].reduce((n, x) => n + x.pasted, 0)
  const minutes = Math.round(d.dictatedMs / 60_000)
  return [pasted > 0 && `${count(pasted, 'word')} pasted`, show === 'all' && d.dictatedMs > 0 && `${minutes || 'under 1'} min dictated`].filter(Boolean)
}

const wordsSay = (x: { words: number | null; pasted: number }) => [x.words && count(x.words, 'word'), x.pasted && `${x.pasted.toLocaleString('en')} pasted`].filter(Boolean).join(', ')

function Day({ d, show }: { d: DayActivity; show: Show }) {
  const menus = useAllNotes()
  const mine = { notes: show === 'messages' ? [] : d.notes, messages: show === 'notes' ? [] : d.messages, todos: show === 'all' ? d.todos : [] }
  const posts = show === 'all' ? d.posts : []
  if (!mine.notes.length && !mine.messages.length && !mine.todos.length && !posts.length) return <Empty>Nothing here that day.</Empty>
  return (
    <>
      <RowGroup
        name="Notes you wrote in"
        items={mine.notes}
        row={(n) => {
          const note = menus.tree.notes.find((x) => x.id === n.id)
          return note ? (
            <NoteRow key={n.id} note={note} when={n.time} by={wordsSay(n)} where={n.folder} menus={menus} />
          ) : (
            <Row key={n.id} icon={<FileX />} text={n.title} under={[wordsSay(n), n.there ? n.folder : 'Deleted since'].filter(Boolean).join(' · ')} time={n.time} />
          )
        }}
      />
      <RowGroup
        name="Messages you sent"
        items={mine.messages}
        row={(m) => <Row key={m.id} message={m.id} icon={<MessageSquare />} text={m.text} under={[wordsSay(m), m.where].filter(Boolean).join(' · ')} time={m.time} />}
      />
      <RowGroup
        name="To-dos done"
        items={mine.todos.map((t, i) => ({ ...t, key: i }))}
        row={(t) => <Row key={t.key} note={t.noteId} icon={<SquareCheck />} text={t.text} under={t.noteId.split('/').pop()!} />}
      />
      <RowGroup
        name={`From your jobs and agents${d.answers ? ` (and ${count(d.answers, 'answer')} in threads)` : ''}`}
        items={posts}
        row={(m) => <Row key={m.id} message={m.id} icon={<MessageSquare />} text={m.text} under={m.where} time={m.time} />}
      />
    </>
  )
}

function Row({ icon, text, under, time, message, note }: { icon: React.ReactNode; text: string; under: string; time?: string; message?: number; note?: string }) {
  const posts = useAllNotes().tree.posts
  const look = cn(noteRow, 'gap-2 px-2 py-2')
  const says = (
    <>
      <span className="mt-0.5 shrink-0 text-muted-foreground [&_svg]:size-4">{icon}</span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-baseline gap-2">
          <span className="min-w-0 flex-1 truncate text-sm font-medium">{text}</span>
          {time && <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{time}</span>}
        </span>
        <span className="truncate text-xs text-muted-foreground">{under}</span>
      </span>
    </>
  )
  const actions = [{ label: 'Copy text', icon: <Copy />, onSelect: () => void copy(text, 'Text') }]
  if (message !== undefined)
    return (
      <PageMenu title={text} actions={actions}>
        {(ref, menuOpen) => (
          <Link ref={ref} data-menu={menuOpen ? '' : undefined} to="/messages/$id" params={{ id: String(message) }} preload={false} data-row className={look}>
            {says}
          </Link>
        )}
      </PageMenu>
    )
  if (note !== undefined)
    return (
      <PageMenu title={text} actions={actions}>
        {(ref, menuOpen) => (
          <Link ref={ref} data-menu={menuOpen ? '' : undefined} {...noteLink(note, posts[note])} data-row className={look}>
            {says}
          </Link>
        )}
      </PageMenu>
    )
  return (
    <RowMenu<HTMLDivElement> model={{ title: text, actions, remind: null }}>
      {(ref, menuOpen) => (
        <div ref={ref} data-menu={menuOpen ? '' : undefined} className={look}>
          {says}
        </div>
      )}
    </RowMenu>
  )
}
