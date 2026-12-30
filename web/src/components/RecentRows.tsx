// A folder's page filtered (?show=): only the notes in it, or in a folder inside it, that I opened last (Opened) or
// that a job, an agent or another app changed last (Updated), by day. Which: server/recent-notes.server.ts.
import { useNavigate } from '@tanstack/react-router'
import { useMemo, useState } from 'react'
import { byDay } from '#/components/DayList'
import { RowGroup } from '#/components/NotesPage'
import { Empty } from '#/components/PaneHeader'
import { NONE_RECENT, RECENT_TABS } from '#/components/RecentNotes'
import type { RecentTab } from '#/components/RecentNotes'
import type { Notes } from '#/components/note-actions'
import { NoteRow } from '#/components/note-rows'
import type { RecentItem } from '#/functions/sidebar'
import { dayLabel } from '#/lib/dates'
import { nameHas } from '#/lib/find-names'
import { goKey } from '#/lib/go-keys'
import { heldRows } from '#/lib/held-rows'
import { findable } from '#/lib/post-title'
import { cn } from '#/lib/utils'

const SHOWS = { folders: 'Folders', ...RECENT_TABS }

/** Under the box, what the page lists: Folders (the folder as it is), Opened or Updated. One is always on. */
export function RecentFilter({ show, top }: { show?: RecentTab; top: boolean }) {
  const navigate = useNavigate()
  return (
    <div role="group" aria-label="Show" className="mx-2 mt-2 flex flex-wrap gap-1.5">
      {(Object.keys(SHOWS) as (keyof typeof SHOWS)[]).map((t) => (
        <button
          key={t}
          type="button"
          aria-pressed={t === (show ?? 'folders')}
          data-go={top && t === 'opened' ? goKey('/folders?show=opened') : undefined}
          onClick={() => void navigate({ to: '.', search: (s) => ({ ...s, show: t === 'folders' ? undefined : t }), state: true, replace: true })}
          className={cn(
            'flex h-7 items-center rounded-full border px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground max-md:h-9 max-md:px-3.5 max-md:text-sm',
            t === (show ?? 'folders') && 'border-foreground/30 bg-accent text-foreground',
          )}
        >
          {SHOWS[t]}
        </button>
      ))}
    </div>
  )
}

const NONE_HERE: typeof NONE_RECENT = {
  opened: 'Notes you open in this folder show here.',
  updated: 'Notes in this folder changed by a job, an agent or another app show here.',
}

/** `q`: what's in the page's box. `side`: the note open beside the list. Its key: the folder and the filter. */
export function RecentRows({ show, path, items: latest, today, q, side, menus }: { show: RecentTab; path: string; items: RecentItem[]; today: string; q: string; side?: string; menus: Notes }) {
  // Opening a note puts it first here. Not while one is beside the list: the rows would move under the pointer.
  // Their names still follow (lib/held-rows.ts).
  const [held, setHeld] = useState({ latest, rows: latest, side })
  if (held.latest !== latest || held.side !== side) setHeld({ latest, side, rows: side ? heldRows(held.rows, held.latest, latest) : latest })
  const days = useMemo(() => byDay(held.rows.filter((r) => nameHas(q)(findable(r.title)))), [held.rows, q])
  if (!days.length) return <Empty>{held.rows.length ? 'Nothing here by that name.' : path ? NONE_HERE[show] : NONE_RECENT[show]}</Empty>
  return days.map((d) => (
    <RowGroup
      key={d.day}
      name={dayLabel(d.day, today)}
      items={d.items}
      row={(i) => <NoteRow key={i.id} note={i} when={i.time} by={byOf(i)} where={whereFrom(path, i.folder)} lines={i.who ? [] : [i.excerpt]} menus={menus} />}
    />
  ))
}

/** A row's folder, from the one the page is of; nothing for a note right in it. */
const whereFrom = (page: string, folder: string) => (folder === page ? undefined : page ? folder.slice(page.length + 1) : folder)

/** Updated: "Scout · +2 lines", without the emoji ("🔭 Scout"). */
const byOf = (i: RecentItem) => i.who && [i.who.replace(/^[^\p{L}\p{N}]+/u, '') || i.who, i.summary].filter(Boolean).join(' · ')
