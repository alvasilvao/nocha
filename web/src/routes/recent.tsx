import { createFileRoute, useLoaderData, useNavigate } from '@tanstack/react-router'
import { FileText, History } from 'lucide-react'
import { useState } from 'react'
import { DayList } from '#/components/DayList'
import { Empty, PaneHeader } from '#/components/PaneHeader'
import { NONE_RECENT, RECENT_TABS } from '#/components/RecentNotes'
import { SmallTabs } from '#/components/SmallTabs'
import { NoteListLink } from '#/components/NoteListLink'
import { NoteMenu, StarButton, useNotes } from '#/components/note-actions'
import type { Notes } from '#/components/note-actions'
import { getRecent } from '#/functions/sidebar'
import type { RecentItem } from '#/functions/sidebar'
import { heldRows } from '#/lib/held-rows'

// The way back to a note, by day as in Notifications: the ones I opened last, or (?show=updated) the ones a
// job, an agent or another app changed last, with who and what (server/recent-notes.server.ts). A long-press
// or a right-click on one has a note's menu.
export const Route = createFileRoute('/recent')({
  validateSearch: (s: Record<string, unknown>): { show?: 'updated' } => (s.show === 'updated' ? { show: 'updated' } : {}),
  loaderDeps: ({ search }) => ({ show: search.show }),
  loader: ({ deps }) => getRecent({ data: deps.show ?? 'opened' }),
  head: () => ({ meta: [{ title: 'Recent · Nocha' }] }),
  component: RecentPage,
})

function RecentPage() {
  const { items: latest, today } = Route.useLoaderData()
  const { show: tab = 'opened', side } = Route.useSearch()
  // Opening a note puts it first here. Not while one is beside the list: the rows would move under the pointer.
  // Their names still follow (lib/held-rows.ts).
  const [held, setHeld] = useState({ tab, latest, rows: latest, side })
  if (held.tab !== tab || held.latest !== latest || held.side !== side)
    setHeld({ tab, latest, side, rows: held.tab === tab && side ? heldRows(held.rows, held.latest, latest) : latest })
  const items = held.rows
  const navigate = useNavigate()
  const { notesTree, stars } = useLoaderData({ from: '__root__' })
  const notes = useNotes(notesTree, stars)
  return (
    <div>
      <PaneHeader title="Recent" icon={<History className="size-5 shrink-0 text-muted-foreground" />}>
        <SmallTabs
          label="Recent notes"
          tabs={RECENT_TABS}
          value={tab}
          onPick={(t) => void navigate({ to: '/recent', search: (s) => ({ side: s.side, show: t === 'updated' ? t : undefined }), state: true, replace: true })}
        />
      </PaneHeader>
      <div className="pb-[30vh]">
        {items.length === 0 && <Empty>{NONE_RECENT[tab]}</Empty>}
        <DayList items={items} today={today} row={(i) => <Row key={i.id} item={i} notes={notes} />} />
      </div>
    </div>
  )
}

function Row({ item, notes }: { item: RecentItem; notes: Notes }) {
  // "🔭 Scout": the emoji is the row's icon.
  const emoji = item.who?.match(/^\p{Extended_Pictographic}\uFE0F?/u)?.[0]
  const who = emoji ? item.who!.slice(emoji.length).trim() : item.who
  return (
    <NoteMenu<HTMLDivElement> note={item} notes={notes}>
      {(ref, menuOpen) => (
        <div
          ref={ref}
          data-menu={menuOpen ? '' : undefined}
          data-open={notes.beside === item.id ? '' : undefined}
          className="flex items-start pr-2 select-none [-webkit-touch-callout:none] hover:bg-accent/50 data-[menu]:bg-accent/50 data-[pressed]:bg-accent/50 data-[open]:bg-primary/10"
        >
          <NoteListLink id={item.id} post={item.post} className="flex min-h-[4.25rem] min-w-0 flex-1 items-start gap-3 py-3 pr-2 pl-4">
            <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground [&_svg]:size-4">
              {emoji ?? <FileText />}
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="line-clamp-2 leading-snug font-medium">{item.title}</span>
              <span className="truncate text-sm text-muted-foreground">{[who, item.summary, item.folder || 'Notes'].filter(Boolean).join(' · ')}</span>
            </span>
            <span className="shrink-0 pt-0.5 text-xs text-muted-foreground tabular-nums">{item.time}</span>
          </NoteListLink>
          <span className="pt-1.5">
            <StarButton kind="note" id={item.id} name={item.title} actions={notes.actions} />
          </span>
        </div>
      )}
    </NoteMenu>
  )
}
