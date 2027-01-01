// The boxes for my own sections in the side panel (server/sections.server.ts): which section an item goes in
// (addToSection, from a channel's, folder's or note's menu), and what goes in a section (fillSection, from the
// section's). Both open from anywhere; SectionDialogs, mounted once (__root.tsx), shows them.
import { useLoaderData, useRouter } from '@tanstack/react-router'
import { Check, ListPlus, ListX, Plus } from 'lucide-react'
import { NoteSign } from '#/components/NoteSign'
import { FolderMark } from '#/components/FolderMark'
import { useMemo, useState, useSyncExternalStore } from 'react'
import { ChannelIcon } from '#/components/ChannelIcon'
import { AgentIcon } from '#/components/AgentIcon'
import type { MenuAction } from '#/components/MessageMenu'
import { NewProject } from './NewProject'
import { projectsFolder } from '#/lib/projects'
import { IconPick } from '#/components/IconPick'
import { Button } from '#/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '#/components/ui/dialog'
import { newSection, putInSection } from '#/functions/sections'
import type { PanelSection, SectionItem } from '#/functions/sections'
import { inOnePlace } from '#/lib/dm'
import { namesUnder } from '#/lib/find-names'
import { failed } from '#/lib/notice'
import { joinIcon, splitIcon } from '#/lib/section-icon'
import { fold } from '#/lib/switcher'

type Open = { projectFolder: string } | { item: SectionItem; name: string } | { section: number }

let open: Open | null = null
const listeners = new Set<() => void>()
const set = (next: Open | null) => {
  open = next
  listeners.forEach((l) => l())
}
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** Picks the section `item` goes in, or a new one. */
const addToSection = (item: SectionItem, name: string) => set({ item, name })
/** Finds channels, folders and notes to put in a section. */
export const fillSection = (id: number) => set({ section: id })

export const sameItem = (a: SectionItem, b: SectionItem) => a.kind === b.kind && a.ref === b.ref

/** An item's menu lines about sections; `inSection`: its row is in that one, with the way out of it. */
export const sectionActions = (item: SectionItem, name: string, inSection: PanelSection | undefined, remove: (from: PanelSection) => void): MenuAction[] => [
  { label: 'Add to section…', icon: <ListPlus />, onSelect: () => addToSection(item, name) },
  ...(inSection ? [{ label: `Remove from ${inSection.name}`, icon: <ListX />, onSelect: () => remove(inSection) }] : []),
]

export const openNewProject = (projectFolder = '') => set({ projectFolder })

function ProjectDialog({ initial }: { initial: string }) {
  const { notesTree, projects, channels } = useLoaderData({ from: '__root__' })
  const folders = notesTree.folders.filter((f) => !projects?.some((p) => p.folder === f) &&
    !notesTree.channels.some((c) => f === c.folder || f.startsWith(c.folder + '/')))
  return <NewProject agentIds={channels.filter((c) => c.id.startsWith('dm-')).map((c) => c.id.slice(3))} initial={initial} folders={folders} parent={projectsFolder(notesTree.folders)} close={() => set(null)} />
}

export function SectionDialogs() {
  const now = useSyncExternalStore(subscribe, () => open, () => null)
  if (now && 'projectFolder' in now) return <ProjectDialog initial={now.projectFolder} />
  return (
    <Dialog open={!!now} onOpenChange={(o) => !o && set(null)}>
      {/* The content takes the focus, not the box: no keyboard on a phone until it's tapped. */}
      <DialogContent
        variant="top"
        className="flex max-h-[75dvh] flex-col gap-2 p-4 sm:max-w-md"
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          ;(e.currentTarget as HTMLElement).focus()
        }}
      >
        {now && ('item' in now ? <PickSection {...now} /> : <Fill key={now.section} id={now.section} />)}
      </DialogContent>
    </Dialog>
  )
}

function useSections() {
  const router = useRouter()
  const sections = useLoaderData({ from: '__root__', select: (d) => d.sections ?? [] })
  const save = async (change: () => Promise<unknown>) => {
    try {
      await change()
    } catch (e) {
      failed(e, "Couldn't change the section")
      return false
    }
    await router.invalidate()
    return true
  }
  return { sections, save }
}

const line = 'flex min-h-11 w-full items-center gap-2.5 rounded-md px-2 text-left text-[15px] hover:bg-accent [&_svg]:size-4 [&_svg]:shrink-0'

function PickSection({ item, name }: { item: SectionItem; name: string }) {
  const { sections, save } = useSections()
  const [typed, setTyped] = useState('')
  const [icon, setIcon] = useState('')
  const close = () => set(null)
  return (
    <>
      <DialogTitle className="shrink-0 truncate pr-8 text-[15px] leading-normal font-bold">Add “{name}” to…</DialogTitle>
      <DialogDescription className={inOnePlace(item) ? 'text-xs text-muted-foreground' : 'sr-only'}>
        {inOnePlace(item) ? 'It moves there from where it is in the side panel.' : 'Pick a section, or name a new one'}
      </DialogDescription>
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (typed.trim()) void save(() => newSection({ data: { name: joinIcon(icon, typed), item } })).then((ok) => ok && close())
        }}
      >
        <input
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          maxLength={60}
          placeholder="New section"
          aria-label="New section"
          className="field h-10 min-w-0 flex-1 px-3 text-base"
        />
        {typed.trim() && (
          <Button type="submit" className="h-10">
            Create
          </Button>
        )}
      </form>
      {typed.trim() && (
        <IconPick
          icon={icon}
          onPick={(e) => {
            setIcon(e)
            setTyped(splitIcon(typed).name)
          }}
        />
      )}
      <ul className="-mx-2 min-h-0 overflow-y-auto overscroll-contain">
        {sections.map((s) => {
          const on = s.items.some((i) => sameItem(i, item))
          return (
            <li key={s.id}>
              <button type="button" aria-pressed={on} className={line} onClick={() => void save(() => putInSection({ data: { id: s.id, item, on: !on } })).then((ok) => ok && close())}>
                <span className="min-w-0 flex-1 truncate">{s.name}</span>
                {on && <Check aria-label="In it now" />}
              </button>
            </li>
          )
        })}
      </ul>
    </>
  )
}

/** How many it lists: more letters find the rest. */
const SHOWN = 40

function Fill({ id }: { id: number }) {
  const { sections, save } = useSections()
  const { channels, notesTree } = useLoaderData({ from: '__root__' })
  const [q, setQ] = useState('')
  const section = sections.find((s) => s.id === id)
  // What was in it as this opened comes first, and stays there as it's ticked and unticked.
  const [first] = useState(() => section?.items ?? [])
  const found = useMemo(() => {
    const row = (kind: SectionItem['kind'], ref: string, name: string, icon: React.ReactNode, where = '') => ({ kind, ref, name, icon, where })
    const chats = channels.filter((c) => c.id !== 'daily').map((c) => row('channel', c.id, c.dm?.label ?? c.name, c.dm ? <span className="w-4 text-center"><AgentIcon icon={c.dm.icon} /></span> : <ChannelIcon />))
    const dir = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '')
    const folderRow = (f: string) => row('folder', f, f.split('/').pop()!, <FolderMark />, dir(f))
    const noteRow = (n: { id: string; title: string; folder: string }) => row('note', n.id, n.title, <NoteSign id={n.id} />, n.folder)
    const words = fold(q).split(/\s+/).filter(Boolean)
    if (words.length) {
      const names = namesUnder('', q, notesTree)
      return [...chats.filter((c) => words.every((w) => fold(c.name).includes(w))), ...names.folders.map(folderRow), ...names.notes.map(noteRow)]
    }
    const known = [...chats, ...notesTree.folders.map(folderRow), ...notesTree.notes.map(noteRow)]
    const firstRows = first.flatMap((i) => known.find((k) => sameItem(k, i)) ?? [])
    return [...firstRows, ...[...chats, ...notesTree.folders.filter((f) => !f.includes('/')).map(folderRow)].filter((k) => !first.some((i) => sameItem(k, i)))]
  }, [q, channels, notesTree, first])
  if (!section) return <DialogTitle className="text-[15px] font-bold">That section is gone</DialogTitle>
  return (
    <>
      <DialogTitle className="shrink-0 truncate pr-8 text-[15px] leading-normal font-bold">Add to {section.name}</DialogTitle>
      <DialogDescription className="sr-only">Find channels, folders and notes, and tap the ones to put in it</DialogDescription>
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Find a channel, folder or note"
        aria-label="Find a channel, folder or note"
        autoComplete="off"
        className="field h-10 w-full shrink-0 px-3 text-base"
      />
      <ul className="-mx-2 min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {found.slice(0, SHOWN).map(({ kind, ref, name, icon, where }) => {
          const item = { kind, ref }
          const on = section.items.some((i) => sameItem(i, item))
          const other = inOnePlace(item) && !on ? sections.find((s) => s.items.some((i) => sameItem(i, item))) : undefined
          return (
            <li key={`${kind}:${ref}`}>
              <button type="button" aria-pressed={on} className={line} onClick={() => void save(() => putInSection({ data: { id, item, on: !on } }))}>
                <span className="text-muted-foreground">{icon}</span>
                <span className="min-w-0 truncate">{name}</span>
                <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{other ? `in ${other.name}` : where}</span>
                {on ? <Check aria-label="In it" /> : <Plus aria-hidden className="text-muted-foreground" />}
              </button>
            </li>
          )
        })}
        {found.length > SHOWN && <li className="px-2 py-2 text-xs text-muted-foreground">Type more to narrow it down.</li>}
        {found.length === 0 && <li className="px-2 py-2 text-sm text-muted-foreground">Nothing by that name.</li>}
      </ul>
      <Button className="h-10 self-end" onClick={() => set(null)}>
        Done
      </Button>
    </>
  )
}
