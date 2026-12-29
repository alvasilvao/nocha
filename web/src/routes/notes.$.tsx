import { createFileRoute, redirect, useLoaderData, useLocation, useNavigate, useRouter } from '@tanstack/react-router'
import { AlarmClock, MoreHorizontal } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { toastDeleted } from '#/components/delete-toast'
import { pickFolder } from '#/components/FolderPicker'
import { CaptureButton } from '#/components/CaptureButton'
import { FloatingMic } from '#/components/FloatingMic'
import { AttachButton } from '#/components/AttachButton'
import { NoteBody, STATUS_TEXT, canAutoFocus, useNoteSession } from '#/components/NoteSession'
import { BackLink } from '#/components/PaneHeader'
import { goBack } from '#/lib/page-transition'
import type { Status } from '#/components/NoteSession'
import { Button } from '#/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { loadNoteEditor } from '#/lib/note-editor'
import { copy } from '#/lib/copy'
import { noteSlug } from '#/lib/note-links'
import { noteHref } from '#/lib/switcher'
import { draftKey, renaming } from '#/lib/note-sessions'
import { deleteNote, getNote, moveNote } from '#/functions/notes'
import type { NoteView } from '#/functions/notes'
import { setStarred } from '#/functions/sidebar'
import { useNoteOpened } from '#/hooks/use-note-opened'
import { cn } from '#/lib/utils'
import { OutlineButton } from '#/components/OutlineButton'
import { Backlinks, Changes, News, useNews } from '#/components/NoteAbout'
import { AskAboutNote } from '#/components/AskButton'
import { ExitFull } from '#/components/ExitFull'
import { NoteListBack } from '#/components/NoteListBack'
import { closeSide, sideSlug } from '#/lib/note-list'
import { NoteWhere } from '#/components/NoteWhere'
import { MessageSheet } from '#/components/MessageMenu'
import { useRemindNote } from '#/components/note-reminder'
import { ArticleReader } from '#/components/ArticleReader'
import { remindAction } from '#/components/note-actions'
import { whenAt } from '#/lib/dates'

// One note, always editable: /notes/daily/2026-12-13 (the URL is the note's path in lower case,
// spaces as dashes). Changes save by themselves a moment after you stop typing (and when you leave).
// The title renames the note. ?new focuses the title. #<line> (a heading, or ^ and a block id: a
// [[Note#^k3f9a]] link's) opens it at that line, highlighted for a moment.
export const Route = createFileRoute('/notes/$')({
  // ?edit: a saved article in the editor, not the reading view.
  validateSearch: (s: Record<string, unknown>): { new?: true; edit?: true } => ({
    new: s.new === true || s.new === 'true' ? true : undefined,
    edit: s.edit === true || s.edit === 'true' ? true : undefined,
  }),
  loader: async ({ params, location }) => {
    loadNoteEditor() // along with the note, already on hover or touch
    const slug = params._splat ?? ''
    const note = await getNote({ data: slug })
    // Renamed since: to its address now, at the same line.
    if (note && noteSlug(note.id) !== noteSlug(slug))
      throw redirect({ to: '/notes/$', params: { _splat: noteSlug(note.id) }, search: (s) => s, hash: location.hash, replace: true })
    return note
  },
  head: ({ loaderData }) => ({ meta: [{ title: `${loaderData?.title ?? 'Note'} · Notes · Nocha` }] }),
  component: NotePage,
})

function NotePage() {
  const note = Route.useLoaderData()
  const { edit } = Route.useSearch()
  if (!note) return <Message back>There’s no note at this address.</Message>
  // Keyed by the note, so each note gets a fresh editor and save state.
  if (note.article && !edit) return <ArticleReader key={note.id} note={note} article={note.article} />
  return <Note key={note.id} note={note} />
}

type Existing = NoteView

const safeDecode = (h: string) => {
  try {
    return decodeURIComponent(h.replace(/^#/, ''))
  } catch {
    return h
  }
}

function Note({ note }: { note: Existing }) {
  const { new: isNew } = Route.useSearch()
  // Everything about editing is shared with a post edited in its channel (components/NoteSession.tsx).
  const s = useNoteSession(note)
  useNoteOpened(note.id)
  const reveal = useLocation({ select: (l) => safeDecode(l.hash) || undefined })

  const [news, hideNews] = useNews(note)

  return (
    <div>
      <NoteHeader
        note={note}
        outline={<OutlineButton s={s} />}
        mic={<CaptureButton target={s.voiceTarget} className="max-md:hidden" />}
        status={s.status}
        flush={s.flush}
        blockRef={() => s.editor.current?.blockRef?.() ?? null}
        addFiles={(files) => s.editor.current?.addFiles?.(files)}
        focusTitle={!!isNew}
        onTitleDone={() => s.editor.current?.focus()}
      />
      <FloatingMic />
      <div className="mx-auto max-w-3xl px-4 pt-3 pb-28 md:px-8">
        {news && <News news={news} onClose={hideNews} />}
        <NoteBody
          s={s}
          reveal={reveal}
          onEscape={() => (document.activeElement as HTMLElement | null)?.blur()}
          autoFocus={!isNew && typeof document !== 'undefined' && canAutoFocus()}
        />
        <Backlinks note={note} />
        <Changes note={note} />
      </div>
    </div>
  )
}

function NoteHeader({
  note,
  outline,
  mic,
  status,
  flush,
  blockRef,
  addFiles,
  focusTitle,
  onTitleDone,
}: {
  note: Existing
  outline: React.ReactNode
  /** On a computer; a phone has the floating one. */
  mic: React.ReactNode
  status: Status
  flush: () => Promise<void>
  /** The cursor's line, to link to or quote (NoteEditor's blockRef). */
  blockRef: () => string | null
  addFiles: (files: File[]) => void
  focusTitle: boolean
  onTitleDone: () => void
}) {
  const navigate = useNavigate()
  const router = useRouter()
  const [title, setTitle] = useState(note.title)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (focusTitle) {
      input.current?.focus()
      input.current?.select()
    }
  }, [focusTitle])

  // The side panel's Starred, from the root's loader, so both change together.
  const starred = useLoaderData({ from: '__root__', select: (d) => d.stars.some((x) => x.kind === 'note' && x.ref === note.id) })
  const toggleStar = async () => {
    try {
      await setStarred({ data: { kind: 'note', ref: note.id, on: !starred } })
    } catch {
      return void toast.error(starred ? 'Couldn’t unstar it' : 'Couldn’t star it')
    }
    await router.invalidate()
  }

  const remind = useRemindNote()
  const [reminding, setReminding] = useState(false)

  const move = async (folder: string, name: string) => {
    const r = await renaming(note.id, 'note', () => moveNote({ data: { id: note.id, folder, title: name } }), (x) => x.id)
    if (!r.ok) {
      toast.error(r.error)
      setTitle(note.title)
      return
    }
    if (r.linksUpdated) toast(`Links updated in ${r.linksUpdated} ${r.linksUpdated === 1 ? 'note' : 'notes'}`)
    // There first: reloaded where it is, the page finds no note by the old name.
    await navigate({ to: '/notes/$', params: { _splat: noteSlug(r.id) }, search: {}, state: true, replace: true })
    await router.invalidate()
  }

  const rename = () => {
    const t = title.trim()
    if (!t) return setTitle(note.title)
    if (t !== note.title) move(note.folder, t)
  }

  const moveToFolder = async () => {
    const folder = await pickFolder(note.title, note.folder)
    if (folder !== null) await move(folder, note.title)
  }

  // A quote (![[…]]) or link to the line the cursor is on: its block id is written into it if it has
  // none, and saved now, so the quote shows wherever it's pasted. The clipboard first: Safari allows it
  // only straight from the tap.
  const copyLine = (quote: boolean) => {
    const ref = blockRef()
    if (!ref) return void toast('Put the cursor on a line with text first')
    navigator.clipboard?.writeText(`${quote ? '!' : ''}[[${note.title}#${ref}]]`)
    toast(quote ? 'Quote copied: paste it on a line of its own' : 'Link copied')
    void flush()
  }

  const remove = async () => {
    // Saved first, so Undo brings back what's on screen.
    await flush()
    const r = await deleteNote({ data: note.id })
    if (!r.ok) return toast.error(r.error)
    localStorage.removeItem(draftKey(note.id))
    toastDeleted(`Deleted “${note.title}”`, r.undo, async () => {
      await router.invalidate()
      await navigate({ to: '/notes/$', params: { _splat: noteSlug(note.id) }, search: {} })
    })
    // Back where it was opened from (lib/page-transition.ts), as the ‹ arrow would.
    goBack(router, 'arrow')
    // A list with this note beside it: without it.
    const off = router.subscribe('onResolved', () => {
      off()
      if (sideSlug(router) === noteSlug(note.id)) closeSide(router)
    })
  }

  return (
    <header className="sticky top-0 z-10 border-b bg-background/85 pt-[calc(env(safe-area-inset-top)+0.5rem)] pb-1.5 backdrop-blur-md">
      <div className="mx-auto flex max-w-3xl items-center gap-1 px-2 md:px-8">
        <NoteListBack />
        <div className="min-w-0 flex-1 pl-1 md:pl-0">
          <NoteWhere note={note} />
          <input
            ref={input}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={rename}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                // A new name reopens the note under it, whose editor takes the focus itself.
                const renaming = title.trim() && title.trim() !== note.title
                input.current?.blur()
                if (!renaming) onTitleDone()
              } else if (e.key === 'Escape') {
                setTitle(note.title)
                onTitleDone()
              }
            }}
            aria-label="Title"
            className="w-full truncate bg-transparent text-lg font-title outline-none"
          />
          {note.reminderAt !== null && (
            <button type="button" onClick={() => setReminding(true)} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
              <AlarmClock className="size-3" /> {whenAt(note.reminderAt)}
            </button>
          )}
        </div>
        <span
          className={cn('shrink-0 text-xs text-muted-foreground tabular-nums', status === 'error' && 'text-destructive')}
          aria-live="polite"
        >
          {STATUS_TEXT[status]}
        </span>
        {outline}
        <AskAboutNote noteId={note.id} />
        <ExitFull note={note} flush={flush} />
        <AttachButton onFiles={addFiles} />
        {mic}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon-sm" variant="ghost" aria-label="Note menu">
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={toggleStar}>{starred ? 'Unstar' : 'Star'}</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setReminding(true)}>Remind me…</DropdownMenuItem>
            <DropdownMenuItem onSelect={moveToFolder}>Move to folder…</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void copy(location.origin + noteHref(note.id), 'Link')}>Copy link</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void copy(`[[${note.title}]]`, '[[Link]]')}>Copy [[link]]</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => copyLine(true)}>Copy quote of this line</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => copyLine(false)}>Copy link to this line</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={remove} className="text-destructive focus:text-destructive">
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <MessageSheet
          model={{
            title: note.title,
            actions: [remindAction(note.reminderAt)],
            remind: { dueAt: note.reminderAt, set: (dueAt) => void remind(note.id, dueAt) },
          }}
          open={reminding}
          view="remind"
          onClose={() => setReminding(false)}
        />
      </div>
    </header>
  )
}

function Message({ children, back }: { children: React.ReactNode; back?: boolean }) {
  return (
    <div>
      {back && (
        <header className="px-2 pt-[calc(env(safe-area-inset-top)+0.5rem)] md:hidden">
          <BackLink label="Back" />
        </header>
      )}
      <div className="px-6 py-16 text-center text-sm text-muted-foreground">{children}</div>
    </div>
  )
}
