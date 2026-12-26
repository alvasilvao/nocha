import { Link, useLocation, useMatch, useRouter } from '@tanstack/react-router'
import {
  ArrowUpDown,
  ArrowUpToLine,
  Bell,
  BellOff,
  CheckCheck,
  ChevronRight,
  CircleDot,
  FileText,
  Folder,
  Hash,
  MessagesSquare,
  NotebookPen,
  SquarePen,
  Star,
  StarOff,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { BandIcons } from '#/components/NavRail'
import { NochaMenu, SECTION_ICONS } from '#/components/NochaMenu'
import type { Section } from '#/components/NavRail'
import { FolderContents, NotesSection, useNotes } from '#/components/NotesSection'
import { RecentSection } from '#/components/RecentNotes'
import { TagsSection } from '#/components/TagsSection'
import type { Node, Notes, Tree } from '#/components/NotesSection'
import { SetupList } from '#/components/SetupList'
import { UpdateRow } from '#/components/UpdateRow'
import { ReorderList } from '#/components/ReorderList'
import type { ReorderItem } from '#/components/ReorderList'
import { Button } from '#/components/ui/button'
import { sectionArrow, sectionTrigger, sidebarIcon, sidebarRow } from '#/components/sidebar-styles'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '#/components/ui/collapsible'
import { MessageSheet, PointMenu } from '#/components/MessageMenu'
import type { MenuAction, MenuModel } from '#/components/MessageMenu'
import { loadChannelWorkers, useChannelWorkers } from '#/hooks/use-channel-workers'
import { useLongPress } from '#/hooks/use-long-press'
import type { SetupStep } from '#/functions/welcome'
import type { ChannelSummary } from '#/functions/channels'
import type { RecentNotes, Star as StarRef } from '#/functions/sidebar'
import { setChannelFlag } from '#/functions/channels'
import { orderChannels, orderStars, setStarred } from '#/functions/sidebar'
import { failed, savedOffline } from '#/lib/notice'
import { enqueue, unreadNow, useOutbox } from '#/lib/outbox'
import type { NoteRef } from '#/lib/note-links'
import { SETTINGS_GROUPS, SETTINGS_SECTIONS } from '#/lib/settings'
import { useStuckDrafts } from '#/lib/unsent-notes'
import { cn } from '#/lib/utils'
import { whenQuiet } from '#/lib/when-quiet'
import { DM_CHANNEL } from '#/lib/dm'
import { useParts } from '#/styles'
import { channelLink } from '#/lib/channel-link'

// A side-panel row: one line, an icon or # before the name. TanStack marks the current page's link
// with data-status="active" (the palette's accent, white text).
const useRow = () => cn(sidebarRow, useParts().panelLink)



/** The Settings page's sections; each opens on its own. Lit: the one shown (Profile when none is named). */
function SettingsNav() {
  const current = useLocation({ select: (l) => SETTINGS_SECTIONS.find((x) => l.pathname === `/settings/${x.id}`)?.id ?? 'profile' })
  const ui = useParts()
  const row = useRow()
  return (
    <div className="hidden md:block">
      {SETTINGS_GROUPS.map((g) => (
        <div key={g.id}>
          {g.name ? <div className={cn(sectionTrigger, 'pointer-events-none')}>{g.name}</div> : <div className="mt-4" />}
          {SETTINGS_SECTIONS.filter((x) => x.group === g.id).map((x) => {
            const Icon = SECTION_ICONS[x.id]
            return (
              <Link
                key={x.id}
                to="/settings/{-$section}"
                params={{ section: x.id }}
                // Lit by hand (TanStack's own mark would miss Profile when none is named).
                activeProps={{ 'data-status': undefined }}
                className={cn(row, x.id === current && ui.panelLinkOn)}
              >
                <Icon className={sidebarIcon} />
                <span className="flex-1 truncate">{x.name}</span>
              </Link>
            )
          })}
        </div>
      ))}
    </div>
  )
}

/**
 * What's waiting (Catch up, New in notes, Threads, Drafts). On a phone, cards side by side over the
 * list; on a computer the panel is narrow, so rows like the others. Lit: something new in it.
 */
function Shortcut({ to, icon: Icon, name, short = name, n, what, title, lit }: {
  to: '/catch-up' | '/notes-news' | '/threads/{-$thread}' | '/drafts'
  icon: LucideIcon
  name: string
  /** The card's name, where the whole one doesn't fit. */
  short?: string
  n: number
  /** The card's count in words, after the number ("channels"); alone when there's none. */
  what: string
  title: string
  lit: boolean
}) {
  const ui = useParts()
  return (
    // No thread open: a link keeps the address's own otherwise.
    <Link to={to} params={{ thread: undefined }} title={title} aria-label={`${name}: ${title}`} data-lit={lit ? '' : undefined} className={cn(ui.shortcut, 'md:h-(--sidebar-row) md:text-(length:--sidebar-size)')}>
      <Icon className={sidebarIcon} />
      <span className="max-w-full truncate max-md:mt-1.5 md:hidden">{short}</span>
      <span className="hidden flex-1 truncate md:block">{name}</span>
      <span className={cn(ui.shortcutCount, 'max-w-full truncate md:hidden')}>{n > 0 ? `${n} ${what}` : what}</span>
      {n > 0 && <span className={cn(ui.shortcutCount, 'hidden md:block')}>{n}</span>}
    </Link>
  )
}

/**
 * A section's heading ("Starred", "Channels"): its name folds the rows away; beside it, Edit order
 * (drag handles on each row) and, while editing, Done.
 */
function SectionHead({ name, editing, onEdit, canEdit }: { name: string; editing: boolean; onEdit: (on: boolean) => void; canEdit: boolean }) {
  return (
    <div className="flex items-center pr-2">
      <CollapsibleTrigger className={cn(sectionTrigger, 'flex-1')}>
        <ChevronRight className={sectionArrow} />
        {name}
      </CollapsibleTrigger>
      {editing ? (
        <Button size="sm" variant="ghost" className="mt-4 mb-0.5 font-semibold" onClick={() => onEdit(false)}>
          Done
        </Button>
      ) : (
        canEdit && (
          <Button
            size="icon-sm"
            variant="ghost"
            className="mt-4 mb-0.5 text-muted-foreground"
            title={`Edit order of ${name}`}
            aria-label={`Edit order of ${name}`}
            onClick={() => onEdit(true)}
          >
            <ArrowUpDown />
          </Button>
        )
      )}
    </div>
  )
}

/** A starred item that's still there: its channel, folder or note. */
type Starred =
  | { key: string; kind: 'channel'; channel: ChannelSummary }
  | { key: string; kind: 'folder'; folder: Node }
  | { key: string; kind: 'note'; note: NoteRef }

const starKey = (s: StarRef) => `${s.kind}:${s.ref}`
const fromKey = (key: string): StarRef => {
  const i = key.indexOf(':')
  return { kind: key.slice(0, i) as StarRef['kind'], ref: key.slice(i + 1) }
}

/** Saves an order, then reloads the panel (or says it failed). */
const saveOrder = async (save: () => Promise<unknown>, router: ReturnType<typeof useRouter>) => {
  try {
    await save()
  } catch (e) {
    failed(e, "Couldn't save the order")
  }
  router.invalidate()
}

export function ChannelList({
  section,
  channels,
  stars,
  threads,
  drafts,
  notesTree,
  recent,
  newNotes = 0,
  setup = { left: [], done: [] },
  update = null,
}: {
  /** What the panel shows: Home (Starred, channels, then notes), or Settings' sections on a computer. */
  section: Section
  channels: ChannelSummary[]
  stars: StarRef[]
  threads: { unread: number; any: boolean }
  drafts: number
  notesTree: Tree
  /** Notes opened, and notes others changed: Recent, under the Journal. */
  recent?: RecentNotes
  /** Runs that changed notes I haven't seen since: New in notes has a card for each. */
  newNotes?: number
  /** What's left to set up, and what's done: Finish setting up shows it, first. */
  setup?: { left: SetupStep[]; done: SetupStep[] }
  /** A new version of Nocha, out or going in (Settings → About). */
  update?: 'available' | 'updating' | null
}) {
  const router = useRouter()
  const ui = useParts()
  const row = useRow()
  const notes = useNotes(notesTree, stars)
  // Text of notes that couldn't be saved by itself, on this device, with the replies not sent.
  const stuck = useStuckDrafts().length
  const unsent = drafts + stuck
  // For the channels' menus: their agents and jobs.
  useEffect(() => whenQuiet(loadChannelWorkers), [])
  const withUpdates = channels.filter((c) => c.unread > 0 && !c.muted).length
  // Starred, leaving out what's gone since (a note deleted outside Nocha, say).
  const starred = useMemo(() => {
    const byId = new Map(channels.map((c) => [c.id, c]))
    const noteById = new Map(notesTree.notes.map((n) => [n.id, n]))
    return stars.flatMap((s): Starred[] => {
      const key = starKey(s)
      if (s.kind === 'channel') {
        if (s.ref === 'daily') return [] // the Journal has its own row on top
        const channel = byId.get(s.ref)
        return channel ? [{ key, kind: 'channel', channel }] : []
      }
      if (s.kind === 'folder') {
        const folder = notes.folderNodes.get(s.ref)
        return folder ? [{ key, kind: 'folder', folder }] : []
      }
      const note = noteById.get(s.ref)
      return note ? [{ key, kind: 'note', note }] : []
    })
  }, [stars, channels, notesTree.notes, notes.folderNodes])
  // A starred channel is in Starred instead; a DM is under DM agents.
  const listed = channels.filter((c) => !c.starred && !c.dm && c.id !== 'daily')
  const journal = channels.find((c) => c.id === 'daily')
  // The default agent's first (lib/dm.ts), then by name.
  const dms = channels
    .filter((c) => c.dm && !c.starred)
    .sort((a, b) => Number(b.id === DM_CHANNEL) - Number(a.id === DM_CHANNEL) || a.dm!.label.localeCompare(b.dm!.label))
  const [editing, setEditing] = useState<'starred' | 'channels' | null>(null)
  // A note opened that's a channel's post (Jobs/Cycling/…): its channel is marked too, where it lives.
  const noteChannel = useMatch({ from: '/notes/$', shouldThrow: false, select: (m) => m.loaderData?.post?.channel })
  return (
    // On a phone the tab bar (NavRail) is fixed along the bottom: the list leaves room for it.
    <nav className="flex min-h-dvh flex-col pt-[env(safe-area-inset-top)] pb-[calc(env(safe-area-inset-bottom)+var(--tab-bar)+1rem)] md:pb-[env(safe-area-inset-bottom)]">
      <header className={cn('sidebar-band', ui.bandHeader)}>
        <h1 className={ui.bandTitle}>
          {/* The app's menu: this Nocha's settings, Help (components/NochaMenu.tsx). */}
          <NochaMenu />
        </h1>
        <div className="flex items-center gap-1">
        <BandIcons />
        </div>
      </header>

      {/* Search is a place of its own (NavRail, /search). */}
      <>
          {/* Settings: its sections, on a computer. A phone shows this panel only at Home (and under a
              swipe back from Settings, which lands there), so it keeps the channels. */}
          <SetupList left={setup.left} done={setup.done} />
          {update && <UpdateRow update={update} className={cn(row, 'mt-1 font-bold text-foreground')} />}
          {section === 'settings' && <SettingsNav />}
          <div className={cn('contents', section === 'settings' && 'md:hidden')}>
          {(withUpdates > 0 || newNotes > 0 || threads.any || unsent > 0) && (
            <div className={ui.shortcuts}>
              {withUpdates > 0 && (
                <Shortcut
                  to="/catch-up"
                  icon={Zap}
                  name="Catch up"
                  n={withUpdates}
                  what={withUpdates === 1 ? 'channel' : 'channels'}
                  title={`${withUpdates} ${withUpdates === 1 ? 'channel' : 'channels'} with new posts`}
                  lit
                />
              )}
              {/* Notes others changed (jobs, Claude, Obsidian), a card a run; not what a post already says. */}
              {newNotes > 0 && (
                <Shortcut
                  to="/notes-news"
                  icon={NotebookPen}
                  name="New in notes"
                  short="Notes"
                  n={newNotes}
                  what={newNotes === 1 ? 'update' : 'updates'}
                  title={`${newNotes} ${newNotes === 1 ? 'run' : 'runs'} changed notes`}
                  lit
                />
              )}
              {/* Your conversations with the bots: new answers count here, not in channels. */}
              {threads.any && (
                <Shortcut
                  to="/threads/{-$thread}"
                  icon={MessagesSquare}
                  name="Threads"
                  n={threads.unread}
                  what={threads.unread > 0 ? 'new' : 'None new'}
                  title={threads.unread ? `New answers in ${threads.unread} ${threads.unread === 1 ? 'thread' : 'threads'}` : 'No new answers'}
                  lit={threads.unread > 0}
                />
              )}
              {/* Replies typed and not sent, on any device. Not unread: never lit. */}
              {unsent > 0 && (
                <Shortcut
                  to="/drafts"
                  icon={SquarePen}
                  name="Drafts"
                  n={unsent}
                  what="unsent"
                  title={stuck ? 'Replies not sent, and text not saved in its note' : `${drafts} ${drafts === 1 ? 'reply' : 'replies'} not sent`}
                  lit={false}
                />
              )}
            </div>
          )}
          {/* Phone: the agents you DM, in a row that slides sideways, so they're on the first screen
              however many channels there are. On a computer they're a section under Channels. */}
          {dms.length > 0 && (
            <nav aria-label="DM agents" className="mt-3 flex snap-x scroll-px-4 gap-2 overflow-x-auto px-4 [scrollbar-width:none] md:hidden">
              {dms.map((c) => (
                <ChannelRow key={c.id} c={c} tile />
              ))}
            </nav>
          )}
          {journal && (
            <div className="mt-3">
              <ChannelRow c={journal} holdsNote={journal.name === noteChannel} first />
            </div>
          )}
          {recent && <RecentSection recent={recent} notes={notes} />}
          {/* Starred: channels, folders and notes, in the order you drag them (stars.server.ts). */}
          {starred.length > 0 && (
            <Collapsible defaultOpen>
              <SectionHead
                name="Starred"
                editing={editing === 'starred'}
                onEdit={(on) => setEditing(on ? 'starred' : null)}
                canEdit={starred.length > 1}
              />
              <CollapsibleContent>
                {editing === 'starred' ? (
                  <ReorderList
                    items={starred.map(starItem)}
                    onMove={(keys) => saveOrder(() => orderStars({ data: keys.map(fromKey) }), router)}
                  />
                ) : (
                  starred.map((s) => <StarredRow key={s.key} s={s} notes={notes} noteChannel={noteChannel} />)
                )}
              </CollapsibleContent>
            </Collapsible>
          )}

          {/* Channels: oldest first, until you drag them or move one to the top. */}
          <Collapsible defaultOpen>
            <SectionHead
              name="Channels"
              editing={editing === 'channels'}
              onEdit={(on) => setEditing(on ? 'channels' : null)}
              canEdit={listed.length > 1}
            />
            <CollapsibleContent>
              {editing === 'channels' ? (
                <ReorderList
                  items={listed.map((c) => ({ id: c.id, label: c.name, icon: <Hash strokeWidth={2.25} /> }))}
                  onMove={(ids) => saveOrder(() => orderChannels({ data: ids }), router)}
                />
              ) : (
                listed.map((c, i) => <ChannelRow key={c.id} c={c} holdsNote={c.name === noteChannel} first={i === 0} />)
              )}
            </CollapsibleContent>
          </Collapsible>

          {/* DM agents (a computer; a phone has the row above): a conversation with an agent, each message a post answered in its thread
              (lib/dm.ts): one per agent. */}
          {dms.length > 0 && (
            <Collapsible defaultOpen className="max-md:hidden">
              <SectionHead name="DM agents" editing={false} onEdit={() => {}} canEdit={false} />
              <CollapsibleContent>
                {dms.map((c) => (
                  <ChannelRow key={c.id} c={c} first />
                ))}
              </CollapsibleContent>
            </Collapsible>
          )}

          {/* The notes tree, under the channels (a folder tagged as a channel shows in both). */}
          <NotesSection notes={notes} />
          <TagsSection tags={notesTree.tags} />
          </div>
      </>

    </nav>
  )
}

const starItem = (s: Starred): ReorderItem =>
  s.kind === 'channel'
    ? { id: s.key, label: s.channel.dm?.label ?? s.channel.name, icon: s.channel.dm ? <span>{s.channel.dm.icon}</span> : <Hash strokeWidth={2.25} /> }
    : s.kind === 'folder'
      ? { id: s.key, label: s.folder.name, icon: <Folder /> }
      : { id: s.key, label: s.note.title, icon: <FileText /> }

/** One row of Starred: a channel's row, a folder (opening in place, as in the tree), or a note. */
function StarredRow({ s, notes, noteChannel }: { s: Starred; notes: Notes; noteChannel: string | undefined }) {
  if (s.kind === 'channel') return <ChannelRow c={s.channel} holdsNote={s.channel.name === noteChannel} />
  const tree = {
    depth: 0,
    open: notes.open,
    toggle: notes.toggle,
    full: notes.full,
    showAll: notes.showAll,
    activeId: notes.active?.id,
    actions: notes.actions,
    channels: notes.channels,
    posts: notes.tree.posts,
  }
  if (s.kind === 'note') return <FolderContents node={{ name: '', path: '', folders: [], notes: [s.note] }} inChannel={false} flat {...tree} />
  // Inside a channel's folder: its menu has no "Show as channel" (a channel can't hold another).
  const path = s.folder.path
  const inChannel = [...notes.channels.keys()].some((c) => path.startsWith(c + '/'))
  return <FolderContents node={{ name: '', path: '', folders: [s.folder], notes: [] }} inChannel={inChannel} {...tree} />
}

/**
 * One channel, compact. A long-press on a phone opens its actions in a sheet from the bottom (as a
 * message's: quick, and out from under the thumb); a right-click opens them at the pointer: mark
 * read or unread, star, move to the top, mute, notifications, and the agents and jobs that work in it
 * (each opens on the Agents page). A sideways swipe on a phone is the tab swipe
 * (hooks/use-tab-swipe.ts).
 * `tile`: a DM in the phone's row of agents, its emoji over its name, with the same menu.
 */
function ChannelRow({ c: given, holdsNote, first, tile }: { c: ChannelSummary; holdsNote?: boolean; first?: boolean; tile?: boolean }) {
  const router = useRouter()
  const ui = useParts()
  // Marked read or unread offline: shown as it'll be once sent (lib/outbox.ts).
  const unreadCount = unreadNow(given.id, given.unread, useOutbox())
  const c = unreadCount === given.unread ? given : { ...given, unread: unreadCount }
  const unread = c.unread > 0
  // How it's named in words: #italian, or for a DM the agent ("Assistant").
  const journal = c.id === 'daily'
  const named = c.dm ? c.dm.label : journal ? 'Journal' : `#${c.name}`
  // 'sheet' (finger) or the point right-clicked (mouse); null when closed.
  const [menu, setMenu] = useState<'sheet' | { x: number; y: number } | null>(null)
  const ref = useLongPress<HTMLAnchorElement>((_link, _target, at) => {
    setMenu(at.mouse ? { x: at.x, y: at.y } : 'sheet')
    loadChannelWorkers()
  })
  const workers = useChannelWorkers(c.id)
  const onAgents = (hash: string) => void router.navigate({ to: '/agents', hash })

  const run = async (action: () => Promise<unknown>, done?: string) => {
    try {
      await action()
    } catch (e) {
      failed(e, "Couldn't update the channel")
      return
    }
    router.invalidate()
    if (done) toast(done)
  }
  // Through the outbox: offline, it's kept here and sent when Nocha is back.
  const mark = (read: boolean) =>
    void enqueue({ kind: 'channel-read', channelId: c.id, read }).then(
      (r) => r === 'queued' && savedOffline(read ? `${named} marked read on this device` : `${named} marked unread on this device`),
      (e) => failed(e, "Couldn't update the channel"),
    )
  const flag = (f: 'muted' | 'push', on: boolean, done: string) =>
    run(() => setChannelFlag({ data: { channelId: c.id, flag: f, on } }), done)

  const hasPosts = c.lastAt !== null
  const actions: MenuAction[] = [
    ...(unread
      ? [{ label: 'Mark read', icon: <CheckCheck />, onSelect: () => mark(true) }]
      : hasPosts
        ? [{ label: 'Mark unread', icon: <CircleDot />, onSelect: () => mark(false) }]
        : []),
    ...(journal ? [] : [c.starred
      ? {
          label: 'Unstar',
          icon: <StarOff />,
          onSelect: () => run(() => setStarred({ data: { kind: 'channel', ref: c.id, on: false } })),
        }
      : {
          label: 'Star',
          icon: <Star />,
          hint: 'Shown on top, in Starred',
          onSelect: () => run(() => setStarred({ data: { kind: 'channel', ref: c.id, on: true } })),
        }]),
    // In Channels (not Starred, which you drag): straight to the top of the list.
    ...(c.starred || first || tile
      ? []
      : [{ label: 'Move to top', icon: <ArrowUpToLine />, onSelect: () => run(() => orderChannels({ data: [c.id] })) }]),
    {
      label: c.muted ? 'Unmute' : 'Mute',
      icon: c.muted ? <Volume2 /> : <VolumeX />,
      hint: c.muted ? undefined : 'Left out of Catch up',
      onSelect: () => flag('muted', !c.muted, c.muted ? `${named} unmuted` : `${named} muted: left out of Catch up`),
    },
    // Push notifications for this channel; a muted channel never sends them.
    ...(c.muted
      ? []
      : [
          {
            label: c.push ? 'Turn off notifications' : 'Turn on notifications',
            icon: c.push ? <BellOff /> : <Bell />,
            onSelect: () => flag('push', !c.push, c.push ? `${named}: no notifications` : `${named}: notifications on`),
          },
        ]),
    // Last, so the others keep their place.
    ...(workers?.agents ?? []).map((a) => ({
      label: a.label,
      icon: <span aria-hidden>{a.icon}</span>,
      hint: 'Agent',
      group: 'Agents and jobs',
      onSelect: () => onAgents(`agent-${a.id}`),
    })),
    ...(workers?.jobs ?? []).map((j) => ({
      label: j.label,
      icon: <span aria-hidden>{j.icon}</span>,
      hint: 'Job',
      group: 'Agents and jobs',
      onSelect: () => onAgents(`job-${j.name}`),
    })),
  ]
  const model: MenuModel = {
    title: c.dm ? `${c.dm.icon} ${c.dm.label}` : journal ? 'Journal' : `# ${c.name}`,
    subtitle: c.lastWhen ? `Last post: ${c.lastWhen}` : undefined,
    actions,
    remind: null,
  }

  const menus = (
    <>
      <MessageSheet model={model} open={menu === 'sheet'} onClose={() => setMenu(null)} />
      {menu !== 'sheet' && <PointMenu model={model} at={menu} onClose={() => setMenu(null)} onView={() => {}} />}
    </>
  )

  if (tile && c.dm)
    return (
      <div className="w-20 shrink-0 snap-start">
        <Link
          ref={ref}
          {...channelLink(c.name)}
          preload={unread && !c.muted ? 'viewport' : undefined}
          data-menu={menu ? '' : undefined}
          className="group/tile flex touch-manipulation flex-col items-center gap-1.5 py-1 select-none [-webkit-touch-callout:none] [-webkit-tap-highlight-color:transparent]"
          aria-label={unread && !c.muted ? `${named}, ${c.unread} new` : undefined}
        >
          <span className="relative grid size-14 place-items-center rounded-2xl bg-accent text-[28px] leading-none group-active/tile:bg-foreground/20 group-data-[pressed]/tile:bg-foreground/20">
            <span aria-hidden>{c.dm.icon}</span>
            {unread && !c.muted && (
              <span className={cn(ui.count, ui.countUnread, '-top-1 -right-1')}>{c.unread > 99 ? '99+' : c.unread}</span>
            )}
          </span>
          <span className={cn('max-w-full truncate text-[13px]', unread && !c.muted ? ui.channelUnread : ui.channelRead, c.muted && 'opacity-60')}>
            {c.dm.label}
          </span>
        </Link>
        {menus}
      </div>
    )

  return (
    <div className="relative mx-2 overflow-hidden rounded-md">
      <Link
        ref={ref}
        {...channelLink(c.name)}
        // Unread: likely the next tap, so its messages load while the list is on screen.
        preload={unread && !c.muted ? 'viewport' : undefined}
        data-status={holdsNote ? 'active' : undefined}
        data-menu={menu ? '' : undefined}
        className={cn(sidebarRow, ui.channelRow)}
        aria-label={unread && !c.muted ? `${named}, ${c.unread} new` : undefined}
      >
        {/* # and the name, no preview. Unread channels stand out in bold white, read ones
            are dimmed; the open one takes the accent (and white text, from the row). */}
        <span
          className={cn(
            'flex min-w-0 flex-1 items-center gap-1.5 max-md:gap-3',
            unread && !c.muted ? ui.channelUnread : ui.channelRead,
            c.muted && 'opacity-60',
            'group-data-[status=active]/row:text-inherit group-data-[status=active]/row:opacity-100',
          )}
          title={c.lastWhen ? `Last post: ${c.lastWhen}` : undefined}
        >
          {c.dm ? (
            <span className={cn(sidebarIcon, 'flex items-center justify-center text-[0.95em] leading-none max-md:text-[20px]')} aria-hidden>
              {c.dm.icon}
            </span>
          ) : journal ? (
            <NotebookPen className={cn(sidebarIcon, 'opacity-80')} strokeWidth={2.25} />
          ) : (
            <Hash className={cn(sidebarIcon, 'opacity-80')} strokeWidth={2.25} />
          )}
          <span className="truncate">{c.dm ? c.dm.label : journal ? 'Journal' : c.name}</span>
          {/* Silent: no notifications (turned off, or muted, which is also left out of the counts). */}
          {(c.muted || !c.push) && (
            <BellOff aria-label={c.muted ? 'Muted' : 'No notifications'} className="size-3 shrink-0 opacity-70" />
          )}
        </span>
        {/* Bold already says there's something new: a number only when it's more than one. */}
        {c.unread > 1 && !c.muted && <span className={ui.rowCount}>{c.unread}</span>}
      </Link>
      {menus}
    </div>
  )
}
