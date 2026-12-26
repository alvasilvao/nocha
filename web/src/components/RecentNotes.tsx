// Recent: a way back to a note. Two lists, a tab each: Opened (by me) and Updated (by someone else: a
// job, an agent, Obsidian). In the side panel under the Journal, and on Search before anything's typed.
// Which notes: server/recent-notes.server.ts. The tab, and whether the section is folded, are remembered
// in the browser.
import { Link } from '@tanstack/react-router'
import { ChevronRight, FileText } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { FolderContents } from '#/components/NotesSection'
import type { Notes, Tree } from '#/components/NotesSection'
import { SmallTabs } from '#/components/SmallTabs'
import { sectionArrow, sectionTrigger } from '#/components/sidebar-styles'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '#/components/ui/collapsible'
import type { RecentNotes } from '#/functions/sidebar'
import type { NoteRef } from '#/lib/note-links'
import { noteLink } from '#/lib/note-place'
import { cn } from '#/lib/utils'

const TAB_KEY = 'recent-tab'
const SECTION_KEY = 'recent-section-closed'
const TABS = { opened: 'Opened', updated: 'Updated' } as const
type Tab = keyof typeof TABS
const EMPTY: Record<Tab, string> = {
  opened: 'Notes you open show here.',
  updated: 'Notes changed by a job, an agent or another app show here.',
}

function useTab() {
  const [tab, setTab] = useState<Tab>('opened')
  useEffect(() => {
    if (localStorage.getItem(TAB_KEY) === 'updated') setTab('updated')
  }, [])
  const pick = (t: Tab) => {
    setTab(t)
    localStorage.setItem(TAB_KEY, t)
  }
  return [tab, pick] as const
}

/** The tab's notes, and what to say of each: its folder, or who changed it and when. */
function useList(recent: RecentNotes, tab: Tab, all: NoteRef[]) {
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

/** The side panel's section: rows as in the notes tree, with the same menus, a few and then the rest. */
export function RecentSection({ recent, notes }: { recent: RecentNotes; notes: Notes }) {
  const [tab, pick] = useTab()
  const [open, setOpen] = useState(true)
  useEffect(() => setOpen(localStorage.getItem(SECTION_KEY) !== '1'), [])
  const fold = (on: boolean) => {
    setOpen(on)
    if (on) localStorage.removeItem(SECTION_KEY)
    else localStorage.setItem(SECTION_KEY, '1')
  }
  const list = useList(recent, tab, notes.tree.notes)
  if (!recent.opened.length && !recent.updated.length) return null
  return (
    <Collapsible open={open} onOpenChange={fold} asChild>
      <section aria-label="Recent" className="flex flex-col">
        <div className="flex items-center pr-2">
          <CollapsibleTrigger className={cn(sectionTrigger, 'flex-1')}>
            <ChevronRight className={sectionArrow} />
            Recent
          </CollapsibleTrigger>
          {open && <SmallTabs label="Recent notes" tabs={TABS} value={tab} onPick={pick} className="mt-4 mb-0.5 max-md:mt-5" />}
        </div>
        <CollapsibleContent>
          <FolderContents
            // Not a folder's path (those have no colon first): "N more…" opens this list alone.
            node={{ name: '', path: `:recent-${tab}`, folders: [], notes: list.notes }}
            details={list.details}
            flat
            depth={0}
            inChannel={false}
            open={notes.open}
            toggle={notes.toggle}
            full={notes.full}
            showAll={notes.showAll}
            activeId={notes.active?.id}
            actions={notes.actions}
            channels={notes.channels}
            posts={notes.tree.posts}
          />
          {list.notes.length === 0 && <p className="px-5 py-1.5 text-sm text-muted-foreground">{EMPTY[tab]}</p>}
        </CollapsibleContent>
      </section>
    </Collapsible>
  )
}

const ON_SEARCH = 8

/** On the Search page, before anything's typed. */
export function RecentOnSearch({ recent, tree }: { recent: RecentNotes; tree: Tree }) {
  const [tab, pick] = useTab()
  const list = useList(recent, tab, tree.notes)
  if (!recent.opened.length && !recent.updated.length) return null
  return (
    <section aria-label="Recent" className="pt-2">
      <div className="mx-4 mb-1 flex items-center justify-between">
        <h2 className="text-xs font-medium text-muted-foreground">Recent notes</h2>
        <SmallTabs label="Recent notes" tabs={TABS} value={tab} onPick={pick} />
      </div>
      {list.notes.slice(0, ON_SEARCH).map((n) => (
        <Link
          key={n.id}
          {...noteLink(n.id, tree.posts[n.id])}
          className="mx-2 flex items-center gap-2 rounded-lg px-2 py-2 text-sm transition-colors hover:bg-accent"
        >
          <FileText className="size-4 shrink-0 text-muted-foreground" />
          <span className="truncate font-medium">{n.title}</span>
          <span className="ml-auto max-w-[45%] shrink-0 truncate text-xs text-muted-foreground">{list.details.get(n.id)}</span>
        </Link>
      ))}
      {list.notes.length === 0 && <p className="px-4 py-2 text-sm text-muted-foreground">{EMPTY[tab]}</p>}
    </section>
  )
}
