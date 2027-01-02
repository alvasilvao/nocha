import { ConnectionStatus } from '#/components/ConnectionStatus'
import { ProjectMark } from '#/components/ProjectMark'
import type { ProjectLink } from '#/lib/projects'
import { useNewProject } from '#/hooks/use-new-project'
import { Link, useLocation, useMatch, useRouter } from '@tanstack/react-router'
import {
  FolderPlus,
  BellOff,
  CheckCheck,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { DraftsMark } from '#/components/DraftsMark'
import { AgentsMark, StarredMark } from '#/components/place-marks'
import { ChannelIcon } from '#/components/ChannelIcon'
import { NoteMark } from '#/components/NoteMark'
import { ReminderMark } from '#/components/ReminderMark'
import { ThreadsDmsMark } from '#/components/ThreadsDmsMark'
import { JournalMark } from '#/components/JournalMark'
import { AgentIcon } from '#/components/AgentIcon'
import { DropLine, dragRow, dropLook, useRowDrop } from '#/components/panel-drag'
import { BandIcons } from '#/components/NavRail'
import { NochaMenu, SECTION_ICONS } from '#/components/NochaMenu'
import type { Section } from '#/components/NavRail'
import { SetupList } from '#/components/SetupList'
import { UpdateRow } from '#/components/UpdateRow'
import { PanelNotes } from '#/components/PanelNotes'
import { PageMenu } from '#/components/RowMenu'
import { SectionHead } from '#/components/SectionHead'
import { NewSectionRow, PanelSections, newSectionAction, useNewSection } from '#/components/PanelSections'
import type { NochaSection } from '#/components/PanelSections'
import type { Tree } from '#/components/note-actions'
import { channelNamed, useChannelMenu, useChannelNow } from '#/components/channel-menu'
import { ReorderList } from '#/components/ReorderList'
import { rowMenuLook, sectionRows, sectionTrigger, sidebarIcon, sidebarRow } from '#/components/sidebar-styles'
import { Collapsible, CollapsibleContent } from '#/components/ui/collapsible'
import { OpenMenu, menuAt } from '#/components/RowMenu'
import type { MenuAt } from '#/components/RowMenu'
import type { MenuAction } from '#/components/MessageMenu'
import { loadChannelWorkers } from '#/hooks/use-channel-workers'
import { useNarrow } from '#/hooks/use-touch'
import { useLongPress } from '#/hooks/use-long-press'
import type { Setup } from '#/functions/welcome'
import type { ChannelSummary } from '#/functions/channels'
import type { PanelSection } from '#/functions/sections'
import type { Star as StarRef } from '#/functions/sidebar'
import { markAll } from '#/lib/mark-all'
import { orderChannels, orderStars } from '#/functions/sidebar'
import { failed } from '#/lib/notice'
import { newNotesNow, remindersNow, useOutbox } from '#/lib/outbox'
import { SETTINGS_GROUPS, SETTINGS_SECTIONS } from '#/lib/settings'
import { useStuckDrafts } from '#/lib/unsent-notes'
import { goKey } from '#/lib/go-keys'
import { CHANNELS, DMS, STARRED } from '#/lib/section-order'
import { byDm } from '#/lib/switcher'
import { withNews } from '#/lib/channel-news'
import { cn } from '#/lib/utils'
import { whenQuiet } from '#/lib/when-quiet'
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
        // Welcome is there once: not here while Finish setting up shows it (components/SetupList.tsx).
        <div key={g.id} className={g.id === 'start' ? 'group-has-data-setup-welcome/panel:hidden' : undefined}>
          {g.name ? <div className={cn(sectionTrigger, 'pointer-events-none')}>{g.name}</div> : <div className="mt-4" />}
          {SETTINGS_SECTIONS.filter((x) => x.group === g.id).map((x) => {
            const Icon = SECTION_ICONS[x.id]
            return (
              <PageMenu key={x.id} title={x.name}>
                {(ref, menuOpen) => (
                  <Link
                    ref={ref}
                    to="/settings/{-$section}"
                    params={{ section: x.id }}
                    // Lit by hand (TanStack's own mark would miss Profile when none is named).
                    activeProps={{ 'data-status': undefined }}
                    data-menu={menuOpen ? '' : undefined}
                    className={cn(row, rowMenuLook, x.id === current && ui.panelLinkOn)}
                  >
                    <Icon className={sidebarIcon} />
                    <span className="flex-1 truncate">{x.name}</span>
                  </Link>
                )}
              </PageMenu>
            )
          })}
        </div>
      ))}
    </div>
  )
}

/**
 * What's waiting (Threads & DMs, Catch up, New in notes, Reminders, Drafts). On a phone, cards side by side over the
 * list; on a computer the panel is narrow, so rows like the others. Lit: something new in it.
 */
function Shortcut({ to, icon: Icon, name, short = name, n, what, title, lit, preload, actions }: {
  to: '/reminders' | '/catch-up' | '/catch-up/all/{-$thread}' | '/notes-news' | '/notes-news/all' | '/threads/{-$thread}' | '/drafts'
  icon: LucideIcon
  name: string
  /** The card's name, where the whole one doesn't fit. */
  short?: string
  n: number
  /** The card's count in words, after the number ("channels"); alone when there's none. */
  what: string
  title: string
  lit: boolean
  /** false: loaded as it's opened, not before. */
  preload?: false
  /** Its menu's own. */
  actions?: MenuAction[]
}) {
  const ui = useParts()
  return (
    <PageMenu title={name} actions={actions}>
      {(ref, menuOpen) => (
        // No thread open: a link keeps the address's own otherwise.
        <Link ref={ref} data-menu={menuOpen ? '' : undefined} to={to} preload={preload} data-go={goKey(to.replace(/(\/all)?(\/\{-\$thread\})?$/, ''))} params={{ thread: undefined }} title={title} aria-label={`${name}: ${title}`} data-lit={lit ? '' : undefined} className={cn(ui.shortcut, rowMenuLook, 'md:h-(--sidebar-row) md:text-(length:--sidebar-size)')}>
          <Icon className={cn(sidebarIcon, 'md:mx-0')} />
          <span className="max-w-full truncate max-md:mt-1.5 md:hidden">{short}</span>
          <span className="hidden flex-1 truncate md:block">{name}</span>
          <span className={cn(ui.shortcutCount, 'max-w-full truncate md:hidden')}>{n > 0 ? `${n} ${what}` : what}</span>
          {n > 0 && <span className={cn(ui.shortcutCount, 'hidden md:block')}>{n}</span>}
        </Link>
      )}
    </PageMenu>
  )
}

const asItem = (c: ChannelSummary) => ({ kind: 'channel' as const, ref: c.id })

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
  sections,
  projects = [],
  sectionOrder,
  notesTree,
  threads,
  reminders = { unread: 0, any: false },
  drafts,
  newNotes: newNotesLoaded = 0,
  anyNotesNews = false,
  setup = { left: [], done: [], did: [], channel: null },
  update = null,
}: {
  /** What the panel shows: Home (the Journal, the notes' pages, then the sections: mine, Starred, Channels, DM agents), or Settings' sections on a computer. */
  section: Section
  channels: ChannelSummary[]
  stars: StarRef[]
  /** My own. */
  projects?: ProjectLink[]
  sections: PanelSection[]
  /** Their order, Nocha's among them (lib/section-order.ts). */
  sectionOrder?: number[]
  notesTree: Tree
  threads: { unread: number; any: boolean }
  /** What came due: to-do alerts and reminders. None in a copy kept offline from before the row. */
  reminders?: { unread: number; any: boolean }
  drafts: number
  /** Runs that changed notes I haven't seen since: New in notes has a card for each. */
  newNotes?: number
  /** Whether there ever were any: its row stays. None in a copy kept offline from before. */
  anyNotesNews?: boolean
  /** What's left to set up, and what's done: Finish setting up shows it, first. */
  setup?: Setup
  /** A new version of Nocha, out or going in (Settings → About). */
  update?: 'available' | 'updating' | null
}) {
  const router = useRouter()
  const newProject = useNewProject()
  const ui = useParts()
  const row = useRow()
  // Text of notes that couldn't be saved by itself, on this device, with the replies not sent.
  const stuck = useStuckDrafts().length
  const unsent = drafts + stuck
  // For the channels' menus: their agents and jobs.
  useEffect(() => whenQuiet(loadChannelWorkers), [])
  // Counting what was just marked, before it's sent (lib/outbox.ts).
  const queued = useOutbox()
  const withUpdates = withNews(channels, queued)
  // Catch up stays with nothing new in it, for what was read earlier.
  const anyPost = channels.some((c) => !c.muted && c.lastAt !== null)
  const newNotes = newNotesNow(newNotesLoaded, queued)
  // So does New in notes, once it had something.
  const showNotesNews = anyNotesNews || newNotes > 0
  const due = remindersNow(reminders.unread, queued)
  // A channel in a section of mine shows only there; a DM is in Starred and DM agents too.
  // Starred: channels and DMs; the Journal has its own row on top, and starred notes and folders a page (routes/starred.tsx).
  const inMine = useMemo(() => new Set(sections.flatMap((s) => s.items.flatMap((i) => (i.kind === 'channel' ? [i.ref] : [])))), [sections])
  const starred = useMemo(() => {
    const byId = new Map(channels.filter((c) => c.dm || !inMine.has(c.id)).map((c) => [c.id, c]))
    return stars.flatMap((s) => (s.kind === 'channel' && s.ref !== 'daily' ? (byId.get(s.ref) ?? []) : []))
  }, [stars, channels, inMine])
  // A starred channel is in Starred instead; DM agents has every DM, starred or in a section too.
  const listed = channels.filter((c) => !c.starred && !c.dm && c.id !== 'daily' && !inMine.has(c.id))
  const journal = channels.find((c) => c.id === 'daily')
  const dms = channels.filter((c) => c.dm).sort(byDm)
  const [editing, setEditing] = useState<'starred' | 'channels' | null>(null)
  // A note opened that's a channel's post (Jobs/Cycling/…): its channel is marked too, where it lives.
  const noteChannel = useMatch({ from: '/notes/$', shouldThrow: false, select: (m) => m.loaderData?.post?.channel })
  const narrow = useNarrow()
  const newSection = newSectionAction(useNewSection())
  const starDrop = useRowDrop('starred', starred.map(asItem), stars)
  const channelDrop = useRowDrop('channels', listed.map(asItem))
  // Nocha's own sections, among mine in the order dragged (PanelSections.tsx).
  const nochas: NochaSection[] = [
    // Starred: channels and DMs, in the order you drag them (stars.server.ts).
    ...(starred.length === 0 ? [] : [{
      id: STARRED,
      name: 'Starred',
      icon: <StarredMark />,
      show: (move) => (
        <Collapsible defaultOpen data-panel-section={STARRED} {...starDrop.drop} className={cn('relative', starDrop.over && starDrop.line === null && dropLook)}>
          <DropLine at={starDrop.line} />
          <SectionHead
            name="Starred"
            editing={editing === 'starred'}
            onEdit={starred.length > 1 ? (on) => setEditing(on ? 'starred' : null) : undefined}
            actions={[...move.actions, newSection]}
            drag={move.drag}
          />
          <CollapsibleContent className={sectionRows}>
            {editing === 'starred' ? (
              <ReorderList
                items={starred.map((c) => ({ id: c.id, label: c.dm ? `@${c.dm.label}` : c.name, icon: c.dm ? <span><AgentIcon icon={c.dm.icon} /></span> : <ChannelIcon strokeWidth={2.25} /> }))}
                onMove={(ids) => saveOrder(() => orderStars({ data: ids.map((ref) => ({ kind: 'channel' as const, ref })) }), router)}
              />
            ) : (
              starred.map((c) => <ChannelRow key={c.id} c={c} holdsNote={c.name === noteChannel} />)
            )}
          </CollapsibleContent>
        </Collapsible>
      ),
    } satisfies NochaSection]),
    // Channels: oldest first, until you drag them or move one to the top.
    {
      id: CHANNELS,
      name: 'Channels',
      icon: <ChannelIcon />,
      show: (move) => (
        <Collapsible defaultOpen data-panel-section={CHANNELS} {...channelDrop.drop} className={cn('relative', channelDrop.over && channelDrop.line === null && dropLook)}>
          <DropLine at={channelDrop.line} />
          <SectionHead
            name="Channels"
            editing={editing === 'channels'}
            onEdit={listed.length > 1 ? (on) => setEditing(on ? 'channels' : null) : undefined}
            actions={[...move.actions, newSection]}
            drag={move.drag}
          />
          <CollapsibleContent className={sectionRows}>
            {editing === 'channels' ? (
              <ReorderList
                items={listed.map((c) => ({ id: c.id, label: c.name, icon: <ChannelIcon strokeWidth={2.25} /> }))}
                onMove={(ids) => saveOrder(() => orderChannels({ data: ids }), router)}
              />
            ) : (
              listed.map((c, i) => <ChannelRow key={c.id} c={c} holdsNote={c.name === noteChannel} first={i === 0} />)
            )}
          </CollapsibleContent>
        </Collapsible>
      ),
    },
    // DM agents (a computer; a phone has them in a row on top): a conversation with an agent, each message a post
    // answered in its thread (lib/dm.ts): one per agent.
    ...(dms.length === 0 || narrow ? [] : [{
      id: DMS,
      name: 'DM agents',
      icon: <AgentsMark />,
      show: (move) => (
        <Collapsible defaultOpen data-panel-section={DMS} className="max-md:hidden">
          <SectionHead name="DM agents" actions={[{ label: 'Go to Agents', icon: <AgentsMark />, onSelect: () => void router.navigate({ to: '/agents' }) }, ...move.actions, newSection]} drag={move.drag} />
          <CollapsibleContent className={sectionRows}>
            {dms.map((c) => (
              <ChannelRow key={c.id} c={c} first inDms />
            ))}
          </CollapsibleContent>
        </Collapsible>
      ),
    } satisfies NochaSection]),
  ]
  return (
    // On a phone the tab bar (NavRail) is fixed along the bottom: the list leaves room for it.
    <nav className="group/panel flex min-h-dvh flex-col pt-[env(safe-area-inset-top)] pb-[calc(env(safe-area-inset-bottom)+var(--tab-bar)+1rem)] md:pb-[env(safe-area-inset-bottom)]">
      <header className={cn('sidebar-band', ui.bandHeader)}>
        <h1 className={ui.bandTitle}>
          {/* The app's menu: this Nocha's settings, Help (components/NochaMenu.tsx). */}
          <NochaMenu />
        </h1>
        <div className="flex items-center gap-1">
          <ConnectionStatus place="logo" />
          <BandIcons />
        </div>
      </header>

      {/* Search is a place of its own (NavRail, /search). */}
      <>
          {/* Settings: its sections, on a computer. A phone shows this panel only at Home (and under a
              swipe back from Settings, which lands there), so it keeps the channels. */}
          <SetupList {...setup} />
          {update && <UpdateRow update={update} className={cn(row, 'mt-1 font-bold text-foreground')} />}
          {section === 'settings' && <SettingsNav />}
          <div className={cn('contents', section === 'settings' && 'md:hidden')}>
          {(reminders.any || anyPost || showNotesNews || threads.any || unsent > 0) && (
            <div className={ui.shortcuts}>
              {/* First: answers to what I asked, in DMs and under posts. New ones count here, not in channels. */}
              {threads.any && (
                <Shortcut
                  to="/threads/{-$thread}"
                  icon={ThreadsDmsMark}
                  name="Threads & DMs"
                  n={threads.unread}
                  what={threads.unread > 0 ? 'new' : 'None new'}
                  title={threads.unread ? `New answers in ${threads.unread} ${threads.unread === 1 ? 'thread' : 'threads'}` : 'No new answers'}
                  lit={threads.unread > 0}
                  actions={threads.unread > 0 ? [{ label: 'Mark all read', icon: <CheckCheck />, onSelect: () => void markAll('threads') }] : []}
                />
              )}
              {anyPost && (
                <Shortcut
                  // What's new a card at a time, as of the tap; nothing new: every post.
                  to={withUpdates > 0 ? '/catch-up' : '/catch-up/all/{-$thread}'}
                  preload={withUpdates > 0 ? false : undefined}
                  icon={ChannelIcon}
                  name="Catch up"
                  n={withUpdates}
                  what={withUpdates === 0 ? 'None new' : withUpdates === 1 ? 'channel' : 'channels'}
                  title={withUpdates ? `${withUpdates} ${withUpdates === 1 ? 'channel' : 'channels'} with new posts` : 'No new posts'}
                  lit={withUpdates > 0}
                  actions={withUpdates > 0 ? [{ label: 'Mark all read', icon: <CheckCheck />, onSelect: () => void markAll('posts') }] : []}
                />
              )}
              {/* Notes others changed (jobs, Claude, Obsidian), a card a run; not what a post already says. */}
              {showNotesNews && (
                <Shortcut
                  // As Catch up: what's new a card at a time; nothing new: every run.
                  to={newNotes > 0 ? '/notes-news' : '/notes-news/all'}
                  preload={newNotes > 0 ? false : undefined}
                  icon={NoteMark}
                  name="New in notes"
                  short="Notes"
                  n={newNotes}
                  what={newNotes === 0 ? 'None new' : newNotes === 1 ? 'update' : 'updates'}
                  title={newNotes ? `${newNotes} ${newNotes === 1 ? 'run' : 'runs'} changed notes` : 'Nothing new in notes'}
                  lit={newNotes > 0}
                  actions={newNotes > 0 ? [{ label: 'Mark all seen', icon: <CheckCheck />, onSelect: () => void markAll('notes') }] : []}
                />
              )}
              {/* After what's new: a reminder due sends its own notification. */}
              {reminders.any && (
                <Shortcut
                  to="/reminders"
                  icon={ReminderMark}
                  name="Reminders"
                  n={due}
                  what={due > 0 ? 'due' : 'None due'}
                  title={due ? `${due} ${due === 1 ? 'to-do or reminder' : 'to-dos and reminders'} due` : 'None due'}
                  lit={due > 0}
                  actions={due > 0 ? [{ label: 'Mark all read', icon: <CheckCheck />, onSelect: () => void markAll('reminders') }] : []}
                />
              )}
              {/* Replies typed and not sent, on any device. Not unread: never lit. */}
              {unsent > 0 && (
                <Shortcut
                  to="/drafts"
                  icon={DraftsMark}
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
              however many channels there are. On a computer they're a section. */}
          {dms.length > 0 && (
            <nav aria-label="DM agents" className="mt-3 flex snap-x scroll-px-2.5 gap-1 overflow-x-auto px-2.5 [scrollbar-width:none] md:hidden">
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
          <PageMenu title="Projects" actions={[{ label: 'New project…', icon: <FolderPlus />, onSelect: () => newProject() }]}>
            {(ref, menuOpen) => (
              <Link ref={ref} to="/projects" data-menu={menuOpen ? '' : undefined} className={cn(row, rowMenuLook)}>
                <ProjectMark className={sidebarIcon} />
                <span className="flex-1 truncate">Projects</span>
              </Link>
            )}
          </PageMenu>
          <PanelNotes tree={notesTree} stars={stars} onPost={!!noteChannel} />
          <PanelSections
            projects={projects}
            sections={sections}
            channels={channels}
            stars={stars}
            tree={notesTree}
            channelRow={(c, s) => <ChannelRow key={c.id} c={c} holdsNote={c.name === noteChannel} inSection={s} />}
            order={sectionOrder}
            nochas={nochas}
          />
          <NewSectionRow />
          </div>
      </>

    </nav>
  )
}

/** Before an agent's name, as it's typed in a reply: on a phone nothing else tells an agent from a channel. */
const At = () => <span aria-hidden className="opacity-60">@</span>

/**
 * One channel, compact. A long-press on a phone opens its actions in a sheet from the bottom (as a
 * message's: quick, and out from under the thumb); a right-click opens them at the pointer: mark
 * read or unread, star, move to the top, mute, notifications, and the agents and jobs that work in it
 * (each opens on the Agents page). A sideways swipe on a phone is the tab swipe
 * (hooks/use-tab-swipe.ts).
 * `inSection`: its row is in that section of mine. `inDms`: in DM agents. `tile`: a DM in the phone's row of agents, its emoji over its name, with the same menu.
 */
function ChannelRow({ c: given, holdsNote, first, tile, inSection, inDms }: { c: ChannelSummary; holdsNote?: boolean; first?: boolean; tile?: boolean; inSection?: PanelSection; inDms?: boolean }) {
  const ui = useParts()
  const c = useChannelNow(given)
  // A DM's answers are counted on Threads & DMs: here, a dot says whose there are.
  const answered = !!c.answers && c.unread === 0
  const unread = c.unread > 0 || answered
  const journal = c.id === 'daily'
  const named = channelNamed(c)
  const news = unread && !c.muted ? `${named}, ${answered ? 'new answer' : `${c.unread} new`}` : undefined
  const [menu, setMenu] = useState<MenuAt>(null)
  const ref = useLongPress<HTMLAnchorElement>((_link, _target, at) => {
    setMenu(menuAt(at))
    loadChannelWorkers()
  })
  const model = useChannelMenu(c, { first: first || tile, inSection })

  const menus = <OpenMenu model={model} at={menu} onClose={() => setMenu(null)} />

  if (tile && c.dm)
    return (
      <div className="w-17 shrink-0 snap-start">
        <Link
          ref={ref}
          {...channelLink(c.name)}
          preload={unread && !c.muted ? 'viewport' : undefined}
          data-menu={menu ? '' : undefined}
          className="group/tile flex touch-manipulation flex-col items-center gap-1.5 py-1 select-none [-webkit-touch-callout:none] [-webkit-tap-highlight-color:transparent]"
          aria-label={news}
        >
          <span className="relative grid size-14 place-items-center rounded-2xl bg-accent text-[28px] leading-none group-active/tile:bg-foreground/20 group-data-[pressed]/tile:bg-foreground/20">
            <span aria-hidden><AgentIcon icon={c.dm.icon} /></span>
            {answered && !c.muted && <span aria-hidden className={cn(ui.unreadDot, 'absolute -top-0.5 -right-0.5 size-3 ring-2 ring-sidebar')} />}
            {c.unread > 0 && !c.muted && (
              <span className={cn(ui.count, ui.countUnread, '-top-1 -right-1')}>{c.unread > 99 ? '99+' : c.unread}</span>
            )}
          </span>
          <span className={cn('max-w-full truncate text-[13px]', unread && !c.muted ? ui.unreadTitle : ui.channelRead, c.muted && 'opacity-60')}>
            <At />{c.dm.label}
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
        {...(journal ? {} : dragRow({ item: asItem(c), name: named, from: inSection ?? (inDms ? 'dms' : c.starred ? 'starred' : 'channels'), elsewhere: c.starred || !!c.dm }))}
        // Unread: likely the next tap, so its messages load while the list is on screen.
        preload={unread && !c.muted ? 'viewport' : undefined}
        data-status={holdsNote ? 'active' : undefined}
        data-go={journal ? goKey('/channels/journal') : undefined}
        data-go-channel={c.id}
        data-menu={menu ? '' : undefined}
        className={cn(sidebarRow, ui.channelRow)}
        aria-label={news}
      >
        {/* ~ and the name, no preview. Unread channels stand out in bold white, read ones
            are dimmed; the open one takes the accent (and white text, from the row). */}
        <span
          className={cn(
            'flex min-w-0 flex-1 items-center gap-1.5 max-md:gap-3',
            unread && !c.muted ? ui.unreadTitle : ui.channelRead,
            c.muted && 'opacity-60',
            'group-data-[status=active]/row:text-inherit group-data-[status=active]/row:opacity-100',
          )}
          title={c.lastWhen ? `Last post: ${c.lastWhen}` : undefined}
        >
          {c.dm ? (
            <span className={cn(sidebarIcon, 'flex items-center justify-center text-[0.95em] leading-none max-md:text-[20px]')} aria-hidden>
              <AgentIcon icon={c.dm.icon} />
            </span>
          ) : journal ? (
            <JournalMark className={cn(sidebarIcon, 'opacity-80')} strokeWidth={2.25} />
          ) : (
            <ChannelIcon className={cn(sidebarIcon, 'opacity-80')} strokeWidth={2.25} />
          )}
          <span className="truncate">{c.dm && <At />}{c.dm ? c.dm.label : journal ? 'Journal' : c.name}</span>
          {/* Silent: no notifications (turned off, or muted, which is also left out of the counts). */}
          {(c.muted || !c.push) && (
            <BellOff aria-label={c.muted ? 'Muted' : 'No notifications'} className="size-3 shrink-0 opacity-70" />
          )}
        </span>
        {/* Bold already says there's something new: a number only when it's more than one. */}
        {c.unread > 1 && !c.muted && <span className={ui.rowCount}>{c.unread}</span>}
        {answered && !c.muted && <span aria-hidden className={cn(ui.unreadDot, 'mr-1 size-2')} />}
      </Link>
      {menus}
    </div>
  )
}
