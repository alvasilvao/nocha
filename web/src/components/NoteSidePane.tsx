// The side pane: a note beside the page, on a computer (from `lg`), opened from a [[link]]
// (hooks/use-open-note.ts) as ?side=<slug> on any page. The same editor as a note page, without
// taking the cursor from the page; links in it open in it, and ‹ steps back through them.
// "Open full" makes it the page; ✕ or Esc closes it. `reveal`: a line to show (?side=<slug>#<line>). The root layout (routes/__root.tsx) loads it.
import { useRouter } from '@tanstack/react-router'
import { ChevronLeft, Maximize2, X } from 'lucide-react'
import { NoteBody, STATUS_TEXT, useNoteSession } from '#/components/NoteSession'
import { Button } from '#/components/ui/button'
import { SIDE_PANE_ATTR } from '#/hooks/use-open-note'
import { useNoteOpened } from '#/hooks/use-note-opened'
import { closeOverlay, overlayDepth } from '#/lib/overlay'
import { noteSlug } from '#/lib/note-links'
import type { NoteView } from '#/functions/notes'
import { cn } from '#/lib/utils'
import { OutlineButton } from '#/components/OutlineButton'
import { NoteWhere } from '#/components/NoteWhere'

/** Closes the pane (lib/overlay.ts): back to the page as it was, or the same address without ?side. */
function useCloseSide() {
  const router = useRouter()
  return () => {
    const { pathname, search, hash } = router.history.location
    const params = new URLSearchParams(search)
    params.delete('side')
    const q = params.toString()
    closeOverlay(router, `${pathname}${q ? `?${q}` : ''}${hash ? `#${hash.replace(/^#/, '')}` : ''}`)
  }
}

export function NoteSidePane({ note, away, slug, reveal }: { note: NoteView | null; away?: boolean; slug: string; reveal?: string }) {
  const close = useCloseSide()
  return (
    <aside
      {...{ [SIDE_PANE_ATTR]: '' }}
      aria-label="Note beside the page"
      className="hidden min-h-0 flex-col border-l lg:col-start-2 lg:row-start-2 lg:flex lg:h-full lg:overflow-y-auto"
    >
      {note ? (
        <SideNote key={note.id} note={note} onClose={close} reveal={reveal} />
      ) : (
        <>
          <SideHeader title="Note" onClose={close} slug={slug} />
          <p className="px-5 py-10 text-center text-sm text-muted-foreground">
            {away ? 'This note isn’t saved on this device yet. It opens once Nocha answers.' : 'There’s no note at this address.'}
          </p>
        </>
      )}
    </aside>
  )
}

function SideNote({ note, onClose, reveal }: { note: NoteView; onClose: () => void; reveal?: string }) {
  const s = useNoteSession(note)
  useNoteOpened(note.id)
  return (
    <>
      <SideHeader title={note.title} slug={noteSlug(note.id)} reveal={reveal} onClose={onClose} status={STATUS_TEXT[s.status]} flush={s.flush} outline={<OutlineButton s={s} />}>
        <NoteWhere note={note} />
      </SideHeader>
      <div className="px-5 pt-3 pb-[30vh]">
        <NoteBody s={s} autoFocus={false} onEscape={onClose} reveal={reveal} />
      </div>
    </>
  )
}

function SideHeader({
  title,
  slug,
  reveal,
  onClose,
  status,
  flush,
  outline,
  children,
}: {
  title: string
  slug: string
  reveal?: string
  onClose: () => void
  status?: string
  flush?: () => Promise<void>
  outline?: React.ReactNode
  children?: React.ReactNode
}) {
  const router = useRouter()
  // Reached from another note in the pane (stacked on it, lib/overlay.ts): ‹ goes back to it.
  const canBack = overlayDepth(router) > 1
  const openFull = async () => {
    await flush?.()
    router.navigate({ to: '/notes/$', params: { _splat: slug }, search: {}, hash: reveal })
  }
  const icon = 'grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground'
  return (
    <header className="sticky top-0 z-20 flex h-(--pane-header) shrink-0 items-center gap-1 border-b bg-background/90 px-3 backdrop-blur-md">
      {canBack && (
        <button type="button" onClick={() => router.history.back()} aria-label="Back to the note before" className={cn(icon, '-ml-1')}>
          <ChevronLeft className="size-5" />
        </button>
      )}
      <div className="min-w-0 flex-1 pl-1">
        <h2 className="truncate text-base leading-tight font-semibold">{title}</h2>
        {children}
      </div>
      {status && <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{status}</span>}
      {outline}
      <Button size="sm" variant="ghost" onClick={openFull} title="Open as the page" className="text-muted-foreground">
        <Maximize2 className="size-3.5" /> Open full
      </Button>
      <button type="button" onClick={onClose} aria-label="Close" title="Close (Esc)" className={icon}>
        <X className="size-4" />
      </button>
    </header>
  )
}
