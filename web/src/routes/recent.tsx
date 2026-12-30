import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { History } from 'lucide-react'
import { useMemo, useState } from 'react'
import { FindBar, NotesBody, NotesHeader, RowGroup, askedIn, useFindBox } from '#/components/NotesPage'
import { NotHere } from '#/components/PageNotice'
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
import { noteSlug } from '#/lib/note-links'

// The way back to a note, by day: the ones I opened last, or (?show=updated) the ones a job, an agent or
// another app changed last, with who and what (server/recent-notes.server.ts).
// ?in=projects/nocha: only the notes in that folder and the ones inside it; a folder's page has the button for it.
export const Route = createFileRoute('/recent')({
  validateSearch: (s: Record<string, unknown>): { in?: string; show?: 'updated'; q?: string } => ({
    ...(s.in !== undefined && s.in !== '' ? { in: String(s.in).slice(0, 1000) } : {}),
    ...(s.show === 'updated' ? { show: 'updated' as const } : {}),
    ...askedIn(s),
  }),
  loaderDeps: ({ search }) => ({ show: search.show, in: search.in }),
  loader: ({ deps }) => getRecent({ data: { list: deps.show, in: deps.in } }),
  head: ({ loaderData }) => ({ meta: [{ title: loaderData?.folder ? `Recent in ${nameOf(loaderData.folder)} · Nocha` : 'Recent · Nocha' }] }),
  component: RecentPage,
})

const nameOf = (folder: string) => folder.slice(folder.lastIndexOf('/') + 1)

function RecentPage() {
  const view = Route.useLoaderData()
  if (!view) return <NotHere what="folder" />
  return <RecentList key={view.folder} {...view} />
}

function RecentList({ folder, items: latest, today }: NonNullable<Awaited<ReturnType<typeof getRecent>>>) {
  const { show: tab = 'opened', side, q: asked } = Route.useSearch()
  // Opening a note puts it first here. Not while one is beside the list: the rows would move under the pointer.
  // Their names still follow (lib/held-rows.ts).
  const [held, setHeld] = useState({ tab, latest, rows: latest, side })
  if (held.tab !== tab || held.latest !== latest || held.side !== side)
    setHeld({ tab, latest, side, rows: held.tab === tab && side ? heldRows(held.rows, held.latest, latest) : latest })
  const [q, setQ] = useFindBox(`recent/${folder}`, asked)
  const days = useMemo(() => byDay(held.rows.filter((r) => nameHas(q)(findable(r.title)))), [held.rows, q])
  const navigate = useNavigate()
  const menus = useAllNotes()
  return (
    <div>
      {folder ? (
        <NotesHeader title={<InFolder folder={folder} />} icon={<History />} menus={menus} folder={folder} />
      ) : (
        <NotesHeader title="Recent" icon={<History />} menus={menus} />
      )}
      <NotesBody>
        <FindBar q={q} setQ={setQ} placeholder={folder ? `Find in ${nameOf(folder)}` : 'Find in Recent'}>
          <SmallTabs
            label="Recent notes"
            tabs={RECENT_TABS}
            value={tab}
            onPick={(t) => void navigate({ to: '/recent', search: (s) => ({ ...s, show: t === 'updated' ? t : undefined }), state: true, replace: true })}
            className="shrink-0"
          />
        </FindBar>
        {!days.length && <Empty>{held.rows.length ? 'Nothing here by that name.' : folder ? NONE_HERE[tab] : NONE_RECENT[tab]}</Empty>}
        {days.map((d) => (
          <RowGroup
            key={d.day}
            name={dayLabel(d.day, today)}
            items={d.items}
            row={(i) => <NoteRow key={i.id} note={i} when={i.time} by={byOf(i)} where={whereFrom(folder, i.folder)} lines={i.who ? [] : [i.excerpt]} menus={menus} />}
          />
        ))}
      </NotesBody>
    </div>
  )
}

const NONE_HERE: typeof NONE_RECENT = {
  opened: 'Notes you open in this folder show here.',
  updated: 'Notes in this folder changed by a job, an agent or another app show here.',
}

/** A row's folder, from the one the page is of; nothing for a note right in it. */
const whereFrom = (page: string, folder: string) => (folder === page ? undefined : page ? folder.slice(page.length + 1) : folder)

/** The title: Recent in /Nocha, the name a link to the folder's page. */
function InFolder({ folder }: { folder: string }) {
  return (
    <span className="flex min-w-0 items-center gap-1">
      <span className="shrink-0">Recent in</span>
      <Link to="/folders/$" params={{ _splat: noteSlug(folder) }} search={(s) => ({ side: s.side })} title={folder} className="min-w-0 truncate rounded-md px-1 hover:bg-accent">
        /{nameOf(folder)}
      </Link>
    </span>
  )
}

/** Updated: "Scout · +2 lines", without the emoji ("🔭 Scout"). */
const byOf = (i: RecentItem) => i.who && [i.who.replace(/^[^\p{L}\p{N}]+/u, '') || i.who, i.summary].filter(Boolean).join(' · ')
