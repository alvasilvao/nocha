// Keyboard ways round Nocha:
// - ⌘/Ctrl+K: the quick switcher, any channel, folder, note or place by a few letters, or Write and Speak (lib/switcher.ts).
// - Alt+↑/↓: the channel above or below in the side panel; with Shift, the next one with unread posts.
// - Shift+Esc: mark everything read (asks first, in a toast).
// - ⌃⌘ or Ctrl+Alt with a letter or a number: straight to a place, or one of the first nine channels (hooks/use-go-keys.ts); the two held show the letters (KeyHints).
// - ⌃⌘ or Ctrl+Alt with K: starts recording, or stops and saves (lib/open-capture.ts).
// - + : the + box, to add a note or a task or ask Claude (CaptureButton listens), outside a text box.
// - ⌘/Ctrl+/: these shortcuts.
// On a phone without a keyboard none of this shows; the Search tab is the way there.
import { useRouter } from '@tanstack/react-router'
import { NoteSign } from '#/components/NoteSign'
import { FolderMark } from '#/components/FolderMark'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { IconTile } from '#/components/IconTile'
import { KeyHints } from '#/components/KeyHints'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '#/components/ui/dialog'
import { useGoKeys } from '#/hooks/use-go-keys'
import { channelWords } from '#/lib/channel-named'
import type { PanelSection } from '#/functions/sections'
import type { ChannelSummary } from '#/functions/channels'
import type { Star } from '#/functions/sidebar'
import { failed, savedOffline } from '#/lib/notice'
import { plainFolders } from '#/lib/find-names'
import { enqueue } from '#/lib/outbox'
import { GO_KEYS } from '#/lib/go-keys'
import type { NoteRef } from '#/lib/note-links'
import { openCapture } from '#/lib/open-capture'
import type { CaptureWay } from '#/lib/open-capture'
import { noteHref } from '#/lib/note-links'
import { ACTIONS, PLACES, numbered, panelOrder, rank, stepChannel, switchItems } from '#/lib/switcher'
import type { SwitchItem } from '#/lib/switcher'
import { cn } from '#/lib/utils'
import { useParts } from '#/styles'
import { channelAt, channelLink } from '#/lib/channel-link'

/** Typing in a note's editor: Alt+↑/↓ there moves lines (CodeMirror), so it's left to the editor. */
const inRichEditor = (t: EventTarget | null) => t instanceof HTMLElement && t.isContentEditable
const inField = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))

/** The channel or DM open now, from the address. */
const currentChannel = () => channelAt(location.pathname)

export const SHORTCUTS: [keys: string, what: string][] = [
  ['⌘/Ctrl K', 'Jump to a channel, folder, note or place, or start writing or speaking'],
  ['+', 'Add a note or a task, or ask your agent'],
  ['⌃⌘ or Ctrl Alt K', 'Speak: starts recording; again, stops and saves (with voice set up)'],
  ['Any letter', 'On To-do, a DM, a thread, All notes or Search: starts typing in its box'],
  ['Alt ↑ / ↓', 'Channel above or below'],
  ['Alt Shift ↑ / ↓', 'Next channel with unread posts'],
  ['Esc', 'Clears the notifications on screen first, then closes what’s open'],
  ['Shift Esc', 'Mark everything read'],
  ['⌘/Ctrl Enter', 'Send a reply or question'],
  ['/', 'In a reply box: commands (/todo, /remind, /run…)'],
  ['⌘/Ctrl /', 'These shortcuts'],
  ['⌃⌘ or Ctrl Alt', 'Held: shows the letter of each place below'],
  ['⌃⌘ or Ctrl Alt 1 … 9', 'The first nine channels and DMs of the side panel'],
]

/** The places' letters, for the list and Help (Agents only with a runner). */
export const goShortcuts = (runner: boolean): [keys: string, what: string][] =>
  GO_KEYS.filter((g) => runner || !g.runner).map((g) => [`⌃⌘ or Ctrl Alt ${g.key.toUpperCase()}`, g.name])

export function QuickSwitcher({
  channels,
  stars,
  sections,
  sectionOrder,
  notes,
  folders,
  folderChannels,
  opened = [],
  runner,
  voice = false,
  onUsed,
}: {
  channels: ChannelSummary[]
  stars: Star[]
  sections: PanelSection[]
  /** Their order, Nocha's among them (lib/section-order.ts). */
  sectionOrder?: number[]
  notes: NoteRef[]
  /** Every folder, and the channels' own among them (not listed twice). */
  folders?: string[]
  folderChannels?: { folder: string }[]
  /** The notes opened last, by id, newest first. */
  opened?: string[]
  runner: boolean
  /** Voice is set up: Speak, and its key. */
  voice?: boolean
  /** Jump to opened by its key, or the places' letters shown or used. */
  onUsed?: (what: 'jump' | 'letters') => void
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [help, setHelp] = useState(false)
  const order = useMemo(() => panelOrder(channels, stars, sections, sectionOrder), [channels, stars, sections, sectionOrder])
  const numbers = useMemo(() => numbered(channels, stars, sections, sectionOrder), [channels, stars, sections, sectionOrder])
  const numberIds = useMemo(() => numbers.map((c) => c.id), [numbers])
  const items = useMemo(
    () => [
      ...ACTIONS.filter((a) => voice || a.does !== 'speak'),
      ...switchItems(order, notes, runner ? PLACES : PLACES.filter((p) => p.href !== '/agents'), plainFolders(folders ?? [], folderChannels ?? [])),
    ],
    [order, notes, runner, voice, folders, folderChannels],
  )
  // The latest of these for the one key listener.
  const latest = useRef({ order, onUsed })
  latest.current = { order, onUsed }

  // Write or Speak, once the dialog here has closed and the focus is back where it was (a note's editor, for Insert).
  const next = useRef<CaptureWay | null>(null)
  const capture = (way: CaptureWay) => {
    if (!open && !help) return openCapture(way)
    next.current = way
    setOpen(false)
    setHelp(false)
  }
  const closed = () => {
    const way = next.current
    next.current = null
    if (way) queueMicrotask(() => openCapture(way))
  }

  const hints = useGoKeys(runner, (to) => {
    setOpen(false)
    setHelp(false)
    onUsed?.('letters')
    void router.navigate({ href: to })
  }, (n) => {
    const c = numbers[n - 1]
    if (!c) return false
    setOpen(false)
    setHelp(false)
    void router.navigate(channelLink(c.name))
    return true
  }, () => {
    if (voice) capture('speak')
    return voice
  })
  useEffect(() => {
    if (hints) latest.current.onUsed?.('letters')
  }, [hints])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey
      if (mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setHelp(false)
        setOpen((o) => !o)
        latest.current.onUsed?.('jump')
        return
      }
      if (mod && !e.altKey && e.key === '/') {
        e.preventDefault()
        setOpen(false)
        setHelp((h) => !h)
        return
      }
      if (e.altKey && !mod && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        if (inRichEditor(e.target)) return
        const next = stepChannel(latest.current.order, currentChannel(), e.key === 'ArrowDown' ? 1 : -1, e.shiftKey)
        e.preventDefault()
        if (next) void router.navigate(channelLink(next.name))
        else if (e.shiftKey) toast('No unread channels', { icon: '✓' })
        return
      }
      if (e.key === 'Escape' && e.shiftKey && !mod && !e.altKey && !inField(e.target)) {
        e.preventDefault()
        toast('Mark everything read?', {
          icon: '✓',
          description: 'Every channel, thread, reminder and new note.',
          action: {
            label: 'Mark read',
            onClick: () =>
              void enqueue({ kind: 'all-read' }).then(
                (r) => (r === 'queued' ? savedOffline('All marked read on this device') : toast('All read', { icon: '✓' })),
                (err) => failed(err),
              ),
          },
        })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [router])

  const go = (item: SwitchItem) => {
    if (item.does) return capture(item.does)
    setOpen(false)
    void router.navigate({ href: item.href })
  }

  return (
    <>
      {hints && <KeyHints runner={runner} voice={voice} channels={numberIds} />}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent variant="top" showCloseButton={false} onCloseAutoFocus={closed} className="gap-0 overflow-hidden p-0 sm:max-w-xl">
          <DialogTitle className="sr-only">Jump to</DialogTitle>
          <DialogDescription className="sr-only">A channel, folder, note or place by name, or Write and Speak</DialogDescription>
          {open && <SwitcherBody items={items} opened={opened} onPick={go} />}
        </DialogContent>
      </Dialog>
      <Dialog open={help} onOpenChange={setHelp}>
        <DialogContent className="sm:max-w-md" onCloseAutoFocus={closed}>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription className="sr-only">What each key does</DialogDescription>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            {[...SHORTCUTS, ...goShortcuts(runner)].map(([keys, what]) => (
              <div key={keys} className="contents">
                <dt>
                  <kbd className="rounded border bg-muted px-1.5 py-0.5 font-mono text-xs whitespace-nowrap">{keys}</kbd>
                </dt>
                <dd className="text-muted-foreground">{what}</dd>
              </div>
            ))}
          </dl>
          <button
            className="justify-self-start text-sm text-primary underline"
            onClick={() => {
              setHelp(false)
              void router.navigate({ to: '/help' })
            }}
          >
            Everything Nocha does: Help
          </button>
        </DialogContent>
      </Dialog>
    </>
  )
}

/** What each kind is under, before anything's typed. */
const GROUP = { channel: 'Unread', folder: 'Folders', note: 'Recently opened', place: 'Places', action: 'Add' }

function SwitcherBody({ items, opened, onPick }: { items: SwitchItem[]; opened: string[]; onPick: (i: SwitchItem) => void }) {
  const ui = useParts()
  const [query, setQuery] = useState('')
  const [at, setAt] = useState(0)
  // Not the note on screen: ⌘K then Enter goes to the one before it.
  const [here] = useState(() => decodeURIComponent(location.pathname))
  const hits = useMemo(
    () => rank(items, query, undefined, opened.filter((id) => decodeURIComponent(noteHref(id)) !== here)),
    [items, query, opened, here],
  )
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => setAt(0), [query])
  useEffect(() => {
    list.current?.querySelector(`[data-at="${at}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [at])

  return (
    <div>
      <input
        autoFocus
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || (e.ctrlKey && e.key === 'n')) {
            e.preventDefault()
            setAt((i) => Math.min(i + 1, hits.length - 1))
          } else if (e.key === 'ArrowUp' || (e.ctrlKey && e.key === 'p')) {
            e.preventDefault()
            setAt((i) => Math.max(i - 1, 0))
          } else if (e.key === 'Enter' && hits[at]) {
            e.preventDefault()
            onPick(hits[at])
          }
        }}
        placeholder="Jump to…"
        aria-label="Jump to"
        className="w-full border-b bg-transparent px-4 py-3 text-base outline-none placeholder:text-muted-foreground"
      />
      <div ref={list} role="listbox" className="max-h-[50vh] overflow-y-auto py-1">
        {hits.map((item, i) => (
          <Fragment key={item.key}>
            {!query.trim() && hits[i - 1]?.kind !== item.kind && (
              <div className="px-4 pt-2 pb-1 text-xs font-medium text-muted-foreground">{GROUP[item.kind]}</div>
            )}
            <button
              data-at={i}
              role="option"
              aria-selected={i === at}
              onMouseMove={() => setAt(i)}
              onClick={() => onPick(item)}
              className={cn('flex w-full items-center gap-2.5 px-4 py-1.5 text-left text-sm', i === at && 'bg-accent')}
            >
              {item.kind === 'note' ? (
                <NoteSign id={item.key.slice('n:'.length)} className="size-5 shrink-0 text-muted-foreground" />
              ) : item.kind === 'folder' ? (
                <FolderMark className="size-5 shrink-0 text-muted-foreground" />
              ) : (
                <IconTile icon={item.icon ?? '#'} size="sm" seed={item.seed} />
              )}
              <span className={cn('truncate', (item.unread ?? 0) > 0 && ui.unreadTitle)}>
                {item.kind === 'channel' && !item.dm ? channelWords(item.label) : item.label}
              </span>
              {item.detail && <span className="truncate text-xs text-muted-foreground">{item.detail}</span>}
              {(item.unread ?? 0) > 0 && <span className="ml-auto text-xs text-muted-foreground tabular-nums">{item.unread}</span>}
            </button>
          </Fragment>
        ))}
        {hits.length === 0 && <p className="px-4 py-4 text-sm text-muted-foreground">Nothing called “{query}”.</p>}
      </div>
      <div className="flex gap-3 border-t px-4 py-2 text-xs text-muted-foreground">
        <span>↑↓ to move</span>
        <span>↵ to open</span>
        <span>Esc to close</span>
      </div>
    </div>
  )
}
