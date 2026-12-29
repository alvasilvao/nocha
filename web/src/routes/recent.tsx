import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { History } from 'lucide-react'
import { useMemo, useState } from 'react'
import { FindBar, NotesBody, NotesHeader, RowGroup, askedIn, useFindBox } from '#/components/NotesPage'
import { Empty } from '#/components/PaneHeader'
import { NONE_RECENT, RECENT_TABS } from '#/components/RecentNotes'
import { SmallTabs } from '#/components/SmallTabs'
import { byDay } from '#/components/DayList'
import { useAllNotes } from '#/components/note-actions'
import { NoteRow } from '#/components/note-rows'
import { getRecent } from '#/functions/sidebar'
import type { RecentItem } from '#/functions/sidebar'
import { nameHas } from '#/lib/find-names'
import { heldRows } from '#/lib/held-rows'
import { findable } from '#/lib/post-title'
import { dayLabel } from '#/lib/dates'

// The way back to a note, by day: the ones I opened last, or (?show=updated) the ones a job, an agent or
// another app changed last, with who and what (server/recent-notes.server.ts).
export const Route = createFileRoute('/recent')({
  validateSearch: (s: Record<string, unknown>): { show?: 'updated'; q?: string } => ({ ...(s.show === 'updated' ? { show: 'updated' as const } : {}), ...askedIn(s) }),
  loaderDeps: ({ search }) => ({ show: search.show }),
  loader: ({ deps }) => getRecent({ data: deps.show ?? 'opened' }),
  head: () => ({ meta: [{ title: 'Recent · Nocha' }] }),
  component: RecentPage,
})

function RecentPage() {
  const { items: latest, today } = Route.useLoaderData()
  const { show: tab = 'opened', side, q: asked } = Route.useSearch()
  // Opening a note puts it first here. Not while one is beside the list: the rows would move under the pointer.
  // Their names still follow (lib/held-rows.ts).
  const [held, setHeld] = useState({ tab, latest, rows: latest, side })
  if (held.tab !== tab || held.latest !== latest || held.side !== side)
    setHeld({ tab, latest, side, rows: held.tab === tab && side ? heldRows(held.rows, held.latest, latest) : latest })
  const [q, setQ] = useFindBox('recent', asked)
  const days = useMemo(() => byDay(held.rows.filter((r) => nameHas(q)(findable(r.title)))), [held.rows, q])
  const navigate = useNavigate()
  const menus = useAllNotes()
  return (
    <div>
      <NotesHeader title="Recent" icon={<History />} menus={menus} />
      <NotesBody>
        <FindBar q={q} setQ={setQ} placeholder="Find in Recent">
          <SmallTabs
            label="Recent notes"
            tabs={RECENT_TABS}
            value={tab}
            onPick={(t) => void navigate({ to: '/recent', search: (s) => ({ ...s, show: t === 'updated' ? t : undefined }), state: true, replace: true })}
            className="shrink-0"
          />
        </FindBar>
        {!days.length && <Empty>{held.rows.length ? 'Nothing here by that name.' : NONE_RECENT[tab]}</Empty>}
        {days.map((d) => (
          <RowGroup
            key={d.day}
            name={dayLabel(d.day, today)}
            items={d.items}
            row={(i) => <NoteRow key={i.id} note={i} when={i.time} by={byOf(i)} where={i.folder} lines={i.who ? [] : [i.excerpt]} menus={menus} />}
          />
        ))}
      </NotesBody>
    </div>
  )
}

/** Updated: "Scout · +2 lines", without the emoji ("🔭 Scout"). */
const byOf = (i: RecentItem) => i.who && [i.who.replace(/^[^\p{L}\p{N}]+/u, '') || i.who, i.summary].filter(Boolean).join(' · ')
