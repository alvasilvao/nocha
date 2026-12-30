// What the pages under Notes share (Recent, Starred, All notes with its tags): the header with New note at its end,
// the box that finds by name with one choice beside it, and rows under small headings. The rows: note-rows.tsx.
import { Link, useNavigate } from '@tanstack/react-router'
import { ChevronRight, FilePlus, History } from 'lucide-react'
import { FolderMark } from '#/components/FolderMark'
import { Fragment, useEffect, useRef, useState } from 'react'
import { PaneHeader } from '#/components/PaneHeader'
import { SmallTabs } from '#/components/SmallTabs'
import type { Notes } from '#/components/note-actions'
import { Button } from '#/components/ui/button'
import { useTypeToStart } from '#/hooks/use-type-to-start'
import type { FolderSort } from '#/functions/notes'
import { goKey } from '#/lib/go-keys'
import { noteSlug } from '#/lib/note-links'
import { cn } from '#/lib/utils'

/** `folder`: where its New note goes ('' is the top). */
export function NotesHeader({ title, icon, menus, folder = '', children }: { title: React.ReactNode; icon: React.ReactNode; menus: Notes; folder?: string; children?: React.ReactNode }) {
  const label = folder ? 'New note here' : 'New note'
  return (
    <PaneHeader title={title} icon={icon}>
      {children}
      <Button size="icon-sm" variant="ghost" title={label} aria-label={label} onClick={() => menus.actions.newNote(folder)}>
        <FilePlus />
      </Button>
    </PaneHeader>
  )
}

/** On All notes, its tags and every folder: Recent (routes/recent.tsx), of all notes or of the folder's (its path). */
export function RecentButton({ folder = '' }: { folder?: string }) {
  const label = folder ? 'Recent in this folder' : 'Recent notes'
  return (
    <Button asChild size="icon-sm" variant="ghost" title={label} aria-label={label}>
      <Link to="/recent" search={(s) => ({ side: s.side, in: folder ? noteSlug(folder) : undefined })} data-go={folder ? undefined : goKey('/recent')}>
        <History />
      </Link>
    </Button>
  )
}

/** ↑/↓: from the box or a row to the row above or below. */
function onArrows(e: React.KeyboardEvent<HTMLElement>) {
  if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || e.metaKey || e.ctrlKey || e.altKey) return
  const stops = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-row]')]
  const next = stops[stops.indexOf(document.activeElement as HTMLElement) + (e.key === 'ArrowDown' ? 1 : -1)]
  if (!stops.includes(document.activeElement as HTMLElement) || !next) return
  e.preventDefault()
  next.focus()
}

/** Under the header: the box, the rows. */
export function NotesBody({ children }: { children: React.ReactNode }) {
  return (
    <div onKeyDown={onArrows} className="page-column px-2 pt-3 pb-28 md:px-6">
      {children}
    </div>
  )
}

/**
 * What's in the box. It starts again in each `place`, and when the address (`asked`, its ?q=) asks for something else than
 * what the box put there (`sent`, not seen in it yet): All notes tapped again, Back.
 */
export function useFindBox(place: string, asked = '') {
  const navigate = useNavigate()
  const [box, setBox] = useState({ place, q: asked, asked, sent: [] as string[] })
  if (box.place !== place) setBox({ place, q: asked, asked, sent: [] })
  else if (box.asked !== asked) {
    const mine = box.sent.indexOf(asked)
    setBox({ place, q: mine < 0 ? asked : box.q, asked, sent: mine < 0 ? [] : box.sent.slice(mine + 1) })
  }
  const q = box.place === place ? box.q : asked
  // What's typed goes in the address a moment later.
  useEffect(() => {
    if (q === asked) return
    const t = setTimeout(() => {
      setBox((b) => ({ ...b, sent: [...b.sent, q] }))
      void navigate({ to: '.', search: (s) => ({ ...s, q: q || undefined }), state: true, replace: true })
    }, 300)
    return () => clearTimeout(t)
  }, [q, asked, place, navigate])
  return [q, (text: string) => setBox((b) => ({ ...b, q: text }))] as const
}

/** ?q= in an address. */
export const askedIn = (s: Record<string, unknown>): { q?: string } => (s.q !== undefined && s.q !== '' ? { q: String(s.q).slice(0, 200) } : {})

/** The box, and beside it the page's one choice (`children`). */
export function FindBar({ q, setQ, placeholder, children }: { q: string; setQ: (q: string) => void; placeholder: string; children?: React.ReactNode }) {
  const find = useRef<HTMLInputElement>(null)
  useTypeToStart(find)
  return (
    <div className="mx-2 flex items-center gap-2">
      <input
        ref={find}
        data-row
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && setQ('')}
        placeholder={placeholder}
        aria-label="Find by name"
        autoComplete="off"
        enterKeyHint="search"
        className="field h-9 min-w-0 flex-1 px-3 text-base max-md:h-11 md:text-sm"
      />
      {children}
    </div>
  )
}

const SORTS: Record<FolderSort, string> = { changed: 'Last changed', name: 'Name' }

/** The order of a folder's or a tag's notes. `hidden`: what's found has its own; the place stays, so the box does too. */
export function SortTabs({ sort, hidden }: { sort?: FolderSort; hidden?: boolean }) {
  const navigate = useNavigate()
  return (
    <SmallTabs
      label="Order"
      tabs={SORTS}
      value={sort ?? 'changed'}
      onPick={(t) => void navigate({ to: '.', search: (s) => ({ ...s, sort: t === 'name' ? t : undefined }), state: true, replace: true })}
      className={cn('shrink-0', hidden && 'invisible')}
    />
  )
}

const SIDES = { folders: 'Folders', tags: 'Tags' }

/** All notes' two sides: by folder (/folders) or by tag (/tags). */
export function AllNotesTabs({ value }: { value: keyof typeof SIDES }) {
  const navigate = useNavigate()
  const onPick = (t: keyof typeof SIDES) =>
    void (t === 'tags'
      ? navigate({ to: '/tags', search: (s) => ({ side: s.side }), replace: true })
      : navigate({ to: '/folders/$', params: { _splat: '' }, search: (s) => ({ side: s.side }), replace: true }))
  return <SmallTabs label="All notes by" tabs={SIDES} value={value} onPick={onPick} className="shrink-0" />
}

/** Where you are, as the page's title: All notes, each folder or tag on the way (a link to it), and this one. Where it
 *  doesn't fit, the ones above give way first; on a phone it has a line of its own, which scrolls sideways. A note open beside the list stays. */
function Crumbs({ of, path, sort, className }: { of: 'folder' | 'tag'; path: string; sort?: FolderSort; className?: string }) {
  const parts = path ? path.split('/') : []
  const all = [{ name: 'All notes', to: '' }, ...parts.map((name, i) => ({ name: of === 'tag' ? `#${name}` : name, to: parts.slice(0, i + 1).join('/') }))]
  const look = 'min-w-6 truncate rounded-md px-1 font-medium max-md:shrink-0 max-md:py-2 text-muted-foreground hover:bg-accent hover:text-foreground'
  return (
    <nav aria-label={of === 'tag' ? 'Tags' : 'Folders'} className={cn('flex min-w-0 items-center', className)}>
      {all.map((c, i) => (
        <Fragment key={c.to}>
          {i > 0 && (of === 'folder' ? <FolderMark aria-hidden className="size-4 shrink-0 text-muted-foreground" /> : <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />)}
          {i === all.length - 1 ? (
            <span aria-current="page" className="max-w-full shrink-0 truncate px-1">
              {c.name}
            </span>
          ) : of === 'folder' ? (
            <Link to="/folders/$" params={{ _splat: noteSlug(c.to) }} search={(s) => ({ side: s.side, sort })} className={look}>
              {c.name}
            </Link>
          ) : c.to ? (
            <Link to="/tags/$" params={{ _splat: c.to }} search={(s) => ({ side: s.side, sort })} className={look}>
              {c.name}
            </Link>
          ) : (
            <Link to="/tags" search={(s) => ({ side: s.side })} className={look}>
              {c.name}
            </Link>
          )}
        </Fragment>
      ))}
    </nav>
  )
}

/** The path as a title: whole on a computer, only the last name on a phone (PathLine has the rest). */
export function PathTitle(p: { of: 'folder' | 'tag'; path: string; sort?: FolderSort }) {
  const name = p.path.split('/').pop()
  return (
    <>
      <Crumbs {...p} className="-ml-1 max-md:hidden" />
      <span className="truncate md:hidden">{name ? (p.of === 'tag' ? `#${name}` : `/${name}`) : 'All notes'}</span>
    </>
  )
}

/** The path on a phone, over the box; nothing at the top. */
export function PathLine(p: { of: 'folder' | 'tag'; path: string; sort?: FolderSort }) {
  if (!p.path) return null
  return <Crumbs {...p} className="mx-1 -mt-2 mb-1 overflow-x-auto text-sm [scrollbar-width:none] md:hidden" />
}

/** Rows under a small heading (Folders, Notes, a day), which sticks under the header while they scroll by. Nothing with no rows. */
export function RowGroup<T>({ name, items, row }: { name: string; items: T[]; row: (item: T) => React.ReactNode }) {
  if (!items.length) return null
  return (
    <section>
      <h2 className="sticky top-[var(--under-head,var(--pane-header))] z-10 bg-background px-2 pt-4 pb-1 text-xs font-semibold text-muted-foreground">{name}</h2>
      {items.map(row)}
    </section>
  )
}

/** A line under the rows: how many more there are, say. */
export const RowsNote = ({ children }: { children: React.ReactNode }) => <p className="px-2 py-3 text-xs text-muted-foreground">{children}</p>
