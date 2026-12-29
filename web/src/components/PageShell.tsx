// A page still loading (lib/page-shell.ts): its own header, with its name and Back, and under it lines where its
// text will be. When it's slow, Nocha's logo and what it's opening, in place of the lines. The times are in styles.css.
import {
  AlarmClock,
  BookOpen,
  Bot,
  CalendarDays,
  ChartNoAxesColumn,
  FolderOpen,
  Hash,
  History,
  Lightbulb,
  ListTodo,
  MessagesSquare,
  NotebookPen,
  Settings,
  ShieldCheck,
  Sparkles,
  SquarePen,
  Star,
  Trash2,
  X,
  Zap,
} from 'lucide-react'
import { useRouter } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { AgentIcon } from '#/components/AgentIcon'
import { ChannelIcon } from '#/components/ChannelIcon'
import { NoteListBack } from '#/components/NoteListBack'
import { NoteWhere } from '#/components/NoteWhere'
import { PaneHeader } from '#/components/PaneHeader'
import { Button } from '#/components/ui/button'
import type { TreeAnswer } from '#/functions/notes'
import type { getSidebar } from '#/functions/sidebar'
import { pagePath } from '#/lib/calendar-link'
import { channelAt, hasThreadAt } from '#/lib/channel-link'
import { namedIn } from '#/lib/channel-named'
import { NOCHA_ICON } from '#/lib/dm'
import { noteSlug } from '#/lib/note-links'
import { goBack } from '#/lib/page-transition'
import { cn } from '#/lib/utils'
import { isWide } from '#/lib/viewport'
import { useParts } from '#/styles'

/** After the shell opens: the logo in place of the lines, then that it's taking long. */
const SLOW_MS = 1900
const LONG_MS = 8000

/** The pages with a name of their own, as their own headers have it (tests/page-shell.test.tsx compares them). */
export const PAGES: Record<string, { title: string; icon: React.ReactNode; posts?: true }> = {
  '/activity': { title: 'Activity', icon: <ChartNoAxesColumn /> },
  '/agents': { title: 'Agents', icon: <Bot /> },
  '/catch-up/all': { title: 'Catch up', icon: <Zap />, posts: true },
  '/drafts': { title: 'Drafts', icon: <SquarePen /> },
  '/later': { title: 'Read later', icon: <BookOpen /> },
  '/new-job': { title: 'New job', icon: <Sparkles /> },
  '/notes-news/all': { title: 'New in notes', icon: <NotebookPen /> },
  '/permissions': { title: 'What agents can reach', icon: <ShieldCheck /> },
  '/recent': { title: 'Recent', icon: <History /> },
  '/reminders': { title: 'Reminders', icon: <AlarmClock /> },
  '/starred': { title: 'Starred', icon: <Star /> },
  '/superpower': { title: 'Superpower your notes', icon: <Zap /> },
  '/threads': { title: 'Threads & DMs', icon: <MessagesSquare />, posts: true },
  '/todo': { title: 'To-do', icon: <ListTodo /> },
  '/trash': { title: 'Trash', icon: <Trash2 /> },
}

type Channels = Awaited<ReturnType<typeof getSidebar>>['channels']
type Shape = 'posts' | 'list' | 'note' | 'cards'
type Looks = { head: React.ReactNode; name: string; shape: Shape }

const decoded = (s: string) => {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

/** The page at `at`: its header, its name in words, and what's under it, as far as they're known before it loads. */
function looksOf(at: string, channels: Channels, tree: TreeAnswer): Looks {
  const path = pagePath(at).replace(/(.)\/$/, '$1')
  const header = (title: React.ReactNode, icon?: React.ReactNode) => <PaneHeader at={at} title={title} icon={icon} />
  const channel = channelAt(path)

  // Wide, a thread opens beside its channel or list: that one's header.
  if (hasThreadAt(path) && !isWide())
    return {
      head: header(
        <span className="flex min-w-0 items-baseline gap-2">
          Thread
          {channel && <span className="truncate text-sm font-normal text-muted-foreground">{namedIn(channels, channel)}</span>}
        </span>,
      ),
      name: 'the thread',
      shape: 'posts',
    }
  if (channel) {
    const dm = channels.find((c) => c.name === channel)?.dm
    const journal = channel === 'journal'
    const name = dm?.label ?? (journal ? 'Journal' : channel)
    const icon = 'size-[1.1rem] shrink-0'
    return {
      head: header(
        <>
          {dm ? (
            <span className="shrink-0 text-[1.05rem] leading-none" aria-hidden>
              <AgentIcon icon={dm.icon} />
            </span>
          ) : journal ? (
            <NotebookPen className={icon} strokeWidth={2.5} />
          ) : (
            <ChannelIcon className={icon} strokeWidth={2.5} />
          )}
          <span className="truncate">{name}</span>
        </>,
      ),
      name: dm || journal ? name : `~${name}`,
      shape: journal ? 'note' : 'posts',
    }
  }

  const [, first = '', rest = ''] = /^\/([^/]+)\/?(.*)$/.exec(path) ?? []
  const leaf = decoded(rest.split('/').pop() ?? '')
  if (first === 'notes' && rest) {
    const slug = noteSlug(decoded(rest))
    const note = tree.notes.find((n) => noteSlug(n.id) === slug)
    return { head: <NoteHead note={note} />, name: note?.title ?? 'the note', shape: 'note' }
  }
  if (first === 'folders') return { head: header(<span className="truncate">{leaf || 'All notes'}</span>, <FolderOpen />), name: leaf || 'All notes', shape: 'list' }
  if (first === 'tags') return { head: header(<span className="truncate">{leaf ? `#${leaf}` : 'All notes'}</span>, <Hash />), name: leaf ? `#${leaf}` : 'All notes', shape: 'list' }
  if (first === 'calendar') return { head: header('Calendar', <span className="hidden md:contents"><CalendarDays /></span>), name: 'Calendar', shape: 'list' }
  if (first === 'settings') {
    const welcome = rest === 'welcome'
    const name = welcome ? 'Welcome' : 'Settings'
    return { head: header(name, welcome ? <Lightbulb /> : <Settings />), name, shape: 'list' }
  }
  if (path === '/catch-up' || path === '/notes-news') {
    const name = path === '/catch-up' ? 'Catch up' : 'New in notes'
    return { head: <CardsHead name={name} />, name, shape: 'cards' }
  }
  const page = PAGES[path] ?? (hasThreadAt(path) ? PAGES[path.replace(/\/[^/]+$/, '')] : undefined)
  if (page) return { head: header(page.title, page.icon), name: page.title, shape: page.posts ? 'posts' : 'list' }
  return { head: header(''), name: '', shape: 'posts' }
}

/** As the note's page has it (routes/notes.$.tsx NoteHeader). */
function NoteHead({ note }: { note?: { id: string; title: string; folder: string } }) {
  return (
    <header className="border-b bg-background pt-[calc(env(safe-area-inset-top)+0.5rem)] pb-1.5">
      <div className="mx-auto flex max-w-3xl items-center gap-1 px-2 md:px-8">
        <NoteListBack />
        <div className="min-w-0 flex-1 pl-1 md:pl-0">
          {note && <NoteWhere note={{ id: note.id, folder: note.folder }} />}
          <h2 className="h-7 truncate text-lg font-title">{note?.title}</h2>
        </div>
      </div>
    </header>
  )
}

/** As the pages that go through cards have it (components/CardsPage.tsx), on the side panel's colour. */
function CardsHead({ name }: { name: string }) {
  const router = useRouter()
  return (
    <header className="grid h-(--pane-header) shrink-0 grid-cols-[1fr_auto_1fr] items-center px-3 pt-[env(safe-area-inset-top)] text-white md:px-5">
      <Button variant="ghost" size="icon-sm" aria-label="Close" title="Close" className="justify-self-start text-white/80 hover:bg-white/10 hover:text-white dark:hover:bg-white/10" onClick={() => goBack(router, 'arrow')}>
        <X className="size-5" />
      </Button>
      <h2 className="text-base font-title">{name}</h2>
    </header>
  )
}

const Bar = ({ className }: { className: string }) => <div className={cn('h-3 rounded-full bg-muted', className)} />

/** Rows' widths: uneven, as text is. */
const WIDTHS = ['w-11/12', 'w-3/4', 'w-5/6', 'w-2/3', 'w-10/12', 'w-3/5']

function Lines({ shape }: { shape: Shape }) {
  const ui = useParts()
  if (shape === 'note')
    return (
      <div className="mx-auto flex max-w-3xl flex-col gap-4 px-4 pt-6 md:px-8">
        <Bar className="mb-2 h-5 w-2/5" />
        {WIDTHS.map((w) => (
          <Bar key={w} className={w} />
        ))}
      </div>
    )
  if (shape === 'list')
    return (
      <div className={cn('flex flex-col gap-7 px-4 pt-7 md:px-5', ui.postColumn)}>
        {WIDTHS.map((w) => (
          <div key={w} className="flex items-center gap-3">
            <div className="size-5 shrink-0 rounded-md bg-muted" />
            <Bar className={w} />
          </div>
        ))}
      </div>
    )
  return (
    <div className={cn('flex flex-col gap-8 px-4 pt-6 md:px-5', ui.postColumn)}>
      {WIDTHS.slice(0, 4).map((w, i) => (
        <div key={w} className="flex gap-3">
          <div className={cn('shrink-0 bg-muted', ui.tileMd)} />
          <div className="flex flex-1 flex-col gap-3 pt-1">
            <Bar className="w-1/4" />
            <Bar className={w} />
            <Bar className={WIDTHS[i + 2]!} />
          </div>
        </div>
      ))}
    </div>
  )
}

/** `beside`: a note is open beside the page, and stays: only the page's own half. */
export function PageShell({ at, beside, channels, notesTree }: { at: string; beside: boolean; channels: Channels; notesTree: TreeAnswer }) {
  const { head, name, shape } = looksOf(at, channels, notesTree)
  const cards = shape === 'cards'
  const [stage, setStage] = useState<'lines' | 'slow' | 'long'>('lines')
  useEffect(() => {
    const slow = setTimeout(() => setStage('slow'), SLOW_MS)
    const long = setTimeout(() => setStage('long'), LONG_MS)
    return () => {
      clearTimeout(slow)
      clearTimeout(long)
    }
  }, [])
  return (
    <div data-page-shell data-no-swipe aria-busy className={cn('absolute inset-0 z-30 flex flex-col overflow-hidden', cards ? 'bg-(--panel)' : 'bg-background', beside && 'lg:right-[max(360px,42%)]')}>
      {head}
      <div className={cn('relative min-h-0 flex-1', cards && 'mx-3 mt-1 overflow-hidden rounded-2xl bg-background shadow-lg shadow-black/25 md:mx-auto md:w-full md:max-w-[46rem]')}>
        <div className="shell-lines absolute inset-0 overflow-hidden" aria-hidden>
          <Lines shape={shape} />
        </div>
        <div role="status" className="absolute inset-0 grid place-items-center px-6 pb-[12vh] text-center">
          {stage !== 'lines' && (
            <div className="shell-slow">
              <AgentIcon icon={NOCHA_ICON} className="size-14 shadow-sm" />
              <p className="mt-4 max-w-xs truncate text-base font-semibold">Opening{name && ` ${name}`}…</p>
              <p className="mt-1 h-5 text-sm text-muted-foreground">{stage === 'long' && 'It’s taking longer than usual.'}</p>
            </div>
          )}
        </div>
      </div>
      {/* Where a card's buttons will be, and the line under them. */}
      {cards && (
        <div aria-hidden className="shrink-0 px-3 pt-4 pb-[calc(var(--safe-bottom)+0.25rem)] md:mx-auto md:w-full md:max-w-[46rem] md:px-0">
          <div className="flex gap-2.5">
            <div className="h-12 flex-1 rounded-xl bg-white/10" />
            <div className="h-12 flex-1 rounded-xl bg-white/10" />
          </div>
          <div className="mt-1 h-8" />
        </div>
      )}
    </div>
  )
}
