// Recent notes on Search, before anything's typed: Opened (by me) and Updated (by someone else: a job, an
// agent, Obsidian), a tab each, remembered in the browser. All of them: All notes, filtered (RecentRows.tsx).
// Which notes: server/recent-notes.server.ts.
import { Link } from '@tanstack/react-router'
import { NoteSign } from '#/components/NoteSign'
import { useEffect, useMemo, useState } from 'react'
import { heldRow } from '#/components/RowMenu'
import { NoteMenu, useAllNotes } from '#/components/note-actions'
import type { Tree } from '#/components/note-actions'
import { SmallTabs } from '#/components/SmallTabs'
import type { RecentNotes } from '#/functions/sidebar'
import type { NoteRef } from '#/lib/note-links'
import { noteLink } from '#/lib/note-place'
import { cn } from '#/lib/utils'
import { noteName } from '#/lib/post-title'

const TAB_KEY = 'recent-tab'
export const RECENT_TABS = { opened: 'Opened by you', updated: 'Updated automatically' } as const
export type RecentTab = keyof typeof RECENT_TABS
export const NONE_RECENT: Record<RecentTab, string> = {
  opened: 'Notes you open show here.',
  updated: 'Notes changed by a job, an agent or another app show here.',
}

function useTab() {
  const [tab, setTab] = useState<RecentTab>('opened')
  useEffect(() => {
    if (localStorage.getItem(TAB_KEY) === 'updated') setTab('updated')
  }, [])
  const pick = (t: RecentTab) => {
    setTab(t)
    localStorage.setItem(TAB_KEY, t)
  }
  return [tab, pick] as const
}

/** The tab's notes, and what to say of each: its folder, or who changed it and when. */
function useList(recent: RecentNotes, tab: RecentTab, all: NoteRef[]) {
  const byId = useMemo(() => new Map(all.map((n) => [n.id, n])), [all])
  return useMemo(() => {
    const rows = tab === 'opened' ? recent.opened.map((id) => ({ id, detail: undefined })) : recent.updated.map((u) => ({ id: u.id, detail: `${u.who} · ${u.when}` }))
    const found = rows.flatMap(({ id, detail }) => {
      const note = byId.get(id)
      return note ? [{ note, detail: detail ?? note.folder.split('/').pop()! }] : []
    })
    return { notes: found.map((f) => f.note), details: new Map(found.map((f) => [f.note.id, f.detail])) }
  }, [recent, tab, byId])
}

const ON_SEARCH = 8

/** On the Search page, before anything's typed. */
export function RecentOnSearch({ recent, tree }: { recent: RecentNotes; tree: Tree }) {
  const [tab, pick] = useTab()
  const list = useList(recent, tab, tree.notes)
  const menus = useAllNotes()
  if (!recent.opened.length && !recent.updated.length) return null
  return (
    <section aria-label="Recent" className="pt-2">
      <div className="mx-4 mb-1 flex flex-wrap items-center justify-between">
        <h2 className="text-xs font-medium text-muted-foreground">Recent notes</h2>
        <SmallTabs className="flex-wrap" label="Recent notes" tabs={RECENT_TABS} value={tab} onPick={pick} />
      </div>
      {list.notes.slice(0, ON_SEARCH).map((n) => (
        <NoteMenu<HTMLAnchorElement> key={n.id} note={n} notes={menus}>
        {(ref, menuOpen) => (
        <Link
          ref={ref}
          data-menu={menuOpen ? '' : undefined}
          {...noteLink(n.id, tree.posts[n.id])}
          className={cn(heldRow, 'mx-2 flex items-center gap-2 rounded-lg px-2 py-2 text-sm transition-colors hover:bg-accent')}
        >
          <NoteSign id={n.id} className="size-4 shrink-0 text-muted-foreground" />
          <span className="truncate font-medium">{noteName(n.title)}</span>
          <span className="ml-auto max-w-[45%] shrink-0 truncate text-xs text-muted-foreground">{list.details.get(n.id)}</span>
        </Link>
        )}
        </NoteMenu>
      ))}
      {list.notes.length === 0 && <p className="px-4 py-2 text-sm text-muted-foreground">{NONE_RECENT[tab]}</p>}
    </section>
  )
}
