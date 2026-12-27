// The side pane: a note beside the page, on a computer (from `lg`), opened from a [[link]] or a list of notes
// (hooks/use-open-note.ts) as ?side=<slug> on any page. The same editor as a note page, without
// taking the cursor from the page; links in it open in it, and ‹ steps back through them.
// A picture, a PDF or another file a note shows opens here too (?side=file:<path>, lib/note-files.ts).
// "Open full" makes it the page; ✕ or Esc closes it. `reveal`: a line to show (?side=<slug>#<line>). The root layout (routes/__root.tsx) loads it.
import { useRouter } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { ChevronLeft, Download, ExternalLink, Maximize2, X } from 'lucide-react'
import { ArticleText } from '#/components/ArticleReader'
import { Backlinks, Changes, News, useNews } from '#/components/NoteAbout'
import { NoteBody, STATUS_TEXT, useNoteSession } from '#/components/NoteSession'
import { Button } from '#/components/ui/button'
import { SIDE_PANE_ATTR } from '#/hooks/use-open-note'
import { useNoteOpened } from '#/hooks/use-note-opened'
import { closeSide, openFull } from '#/lib/note-list'
import { overlayDepth } from '#/lib/overlay'
import { downloadFile, fileKind, isFileSide, sideFile } from '#/lib/note-files'
import type { ShownFile } from '#/lib/note-files'
import { noteSlug } from '#/lib/note-links'
import type { NoteView } from '#/functions/notes'
import { isWide } from '#/lib/viewport'
import { cn } from '#/lib/utils'
import { OutlineButton } from '#/components/OutlineButton'
import { NoteWhere } from '#/components/NoteWhere'

export function NoteSidePane({ note, away, slug, reveal }: { note: NoteView | null; away?: boolean; slug: string; reveal?: string }) {
  const router = useRouter()
  const close = () => closeSide(router)
  const file = sideFile(slug)
  // Esc from the page too (the editor has its own), unless something else takes it: a box, a menu, a dialog.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.shiftKey || e.defaultPrevented || !isWide()) return
      const t = e.target as HTMLElement | null
      if (t?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t?.tagName ?? '') || document.querySelector('[role="dialog"], [role="menu"]')) return
      closeSide(router)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [router])
  return (
    <aside
      {...{ [SIDE_PANE_ATTR]: '' }}
      aria-label="Note beside the page"
      className="hidden min-h-0 flex-col border-l lg:col-start-2 lg:row-start-2 lg:flex lg:h-full lg:overflow-y-auto"
    >
      {file ? (
        <SideFile key={file.url} file={file} onClose={close} />
      ) : note?.article ? (
        <SideArticle key={note.id} note={note} article={note.article} onClose={close} />
      ) : note ? (
        <SideNote key={note.id} note={note} onClose={close} reveal={reveal} />
      ) : (
        <>
          <SideHeader title={isFileSide(slug) ? 'File' : 'Note'} onClose={close} slug={isFileSide(slug) ? undefined : slug} />
          <p className="px-5 py-10 text-center text-sm text-muted-foreground">
            {isFileSide(slug) ? 'There’s no file at this address.' : away ? 'This note isn’t saved on this device yet. It opens once Nocha answers.' : 'There’s no note at this address.'}
          </p>
        </>
      )}
    </aside>
  )
}

/** A file from the notes. A PDF is in the browser's own viewer. */
function SideFile({ file, onClose }: { file: ShownFile; onClose: () => void }) {
  const [failed, setFailed] = useState(false)
  const kind = fileKind(file.name)
  const onError = () => setFailed(true)
  return (
    <>
      <SideHeader
        title={file.name}
        onClose={onClose}
        full={
          <>
            <Button size="icon-sm" variant="ghost" onClick={() => downloadFile(file)} aria-label="Download" title="Download" className="text-muted-foreground">
              <Download />
            </Button>
            <Button size="icon-sm" variant="ghost" onClick={() => window.open(file.url, '_blank', 'noopener')} aria-label="Open in new tab" title="Open in new tab" className="text-muted-foreground">
              <ExternalLink />
            </Button>
          </>
        }
      >
        <p className="truncate text-xs text-muted-foreground">{file.folder || 'All notes'}</p>
      </SideHeader>
      {failed || !kind ? (
        <p className="px-5 py-10 text-center text-sm text-muted-foreground">This file can’t be shown here. It may be gone, or a kind this browser doesn’t open.</p>
      ) : kind === 'page' ? (
        <iframe src={file.url} title={file.name} className="min-h-0 w-full flex-1 bg-white" />
      ) : (
        <div className="grid min-h-0 flex-1 place-items-center p-4">
          {/* The ref: one that failed before the page came to life told nobody. */}
          {kind === 'image' && <img ref={(el) => void (el?.complete && !el.naturalWidth && setFailed(true))} src={file.url} alt={file.name} onError={onError} className="max-h-full max-w-full rounded-lg object-contain" />}
          {kind === 'video' && <video src={file.url} controls playsInline onError={onError} className="max-h-full max-w-full rounded-lg" />}
          {kind === 'audio' && <audio src={file.url} controls onError={onError} className="w-full" />}
        </div>
      )}
    </>
  )
}

/** A saved article, to read as on its page. */
function SideArticle({ note, article, onClose }: { note: NoteView; article: NonNullable<NoteView['article']>; onClose: () => void }) {
  return (
    <>
      <SideHeader title={note.title} slug={noteSlug(note.id)} onClose={onClose}>
        <NoteWhere note={note} />
      </SideHeader>
      <ArticleText note={note} article={article} />
    </>
  )
}

function SideNote({ note, onClose, reveal }: { note: NoteView; onClose: () => void; reveal?: string }) {
  const s = useNoteSession(note)
  useNoteOpened(note.id)
  const [news, hideNews] = useNews(note)
  return (
    <>
      <SideHeader title={note.title} slug={noteSlug(note.id)} reveal={reveal} onClose={onClose} status={STATUS_TEXT[s.status]} flush={s.flush} outline={<OutlineButton s={s} />}>
        <NoteWhere note={note} />
      </SideHeader>
      <div className="px-5 pt-3 pb-[30vh]">
        {news && <News news={news} onClose={hideNews} />}
        <NoteBody s={s} autoFocus={false} onEscape={onClose} reveal={reveal} />
        <Backlinks note={note} />
        <Changes note={note} />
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
  full,
  children,
}: {
  title: string
  /** The note's, for Open full; none for a file. */
  slug?: string
  reveal?: string
  onClose: () => void
  status?: string
  flush?: () => Promise<void>
  outline?: React.ReactNode
  /** In place of Open full. */
  full?: React.ReactNode
  children?: React.ReactNode
}) {
  const router = useRouter()
  // Reached from another note in the pane (stacked on it, lib/overlay.ts): ‹ goes back to it.
  const canBack = overlayDepth(router) > 1
  const toFull = async () => {
    await flush?.()
    if (slug) await openFull(router, slug, reveal)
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
      {full}
      {slug && (
        <Button size="sm" variant="ghost" onClick={toFull} title="Open as the page" className="text-muted-foreground">
          <Maximize2 className="size-3.5" /> Open full
        </Button>
      )}
      <button type="button" onClick={onClose} aria-label="Close" title="Close (Esc)" className={icon}>
        <X className="size-4" />
      </button>
    </header>
  )
}
