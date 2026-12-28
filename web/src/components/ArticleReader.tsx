// A saved article (Read later), to read: its title, properties and text. The note itself, in
// markdown, is behind Edit (?edit on the same address).
import { Link } from '@tanstack/react-router'
import { Check, ExternalLink, Pencil, RotateCcw } from 'lucide-react'
import { useEffect } from 'react'
import { AskAboutNote } from '#/components/AskButton'
import { ExitFull } from '#/components/ExitFull'
import { NoteLinkMenu } from '#/components/NoteLinkMenu'
import { NoteListBack } from '#/components/NoteListBack'
import { Properties } from '#/components/Properties'
import { useAllNotes } from '#/components/note-actions'
import { useDoneNow, useSetDone } from '#/components/SavedList'
import { Button } from '#/components/ui/button'
import { markNotesSeen } from '#/functions/notes'
import { aside } from '#/lib/server-fetch'
import type { NoteView } from '#/functions/notes'
import { useNoteOpened } from '#/hooks/use-note-opened'
import { useOpenLink } from '#/hooks/use-open-note'
import { noteSlug } from '#/lib/note-links'
import { quoteAttr } from '#/lib/quote'

export function ArticleReader({ note, article }: { note: NoteView; article: NonNullable<NoteView['article']> }) {
  return (
    <div>
      <header className="sticky top-0 z-10 border-b bg-background/85 pt-[calc(env(safe-area-inset-top)+0.5rem)] pb-1.5 backdrop-blur-md">
        <div className="mx-auto flex max-w-2xl items-center gap-1 px-2 md:px-8">
          <NoteListBack />
          <span className="min-w-0 flex-1 truncate pl-1 text-sm text-muted-foreground">{article.site}</span>
          <AskAboutNote noteId={note.id} />
          <ExitFull note={note} />
          {article.saved && <MarkRead saved={article.saved} />}
          <Button size="icon-sm" variant="ghost" asChild>
            <Link to="/notes/$" params={{ _splat: noteSlug(note.id) }} search={{ edit: true }} aria-label="Edit the note" title="Edit the note">
              <Pencil />
            </Link>
          </Button>
          <Button size="icon-sm" variant="ghost" asChild>
            <a href={article.url} target="_blank" rel="noopener noreferrer" aria-label="Open the original page" title="Open the original page">
              <ExternalLink />
            </a>
          </Button>
        </div>
      </header>
      <ArticleText note={note} article={article} />
    </div>
  )
}

/** Marks the article read on Read later, or puts it back: ✓ in the bar, or in words after the text (`full`). */
function MarkRead({ saved, full = false }: { saved: NonNullable<NonNullable<NoteView['article']>['saved']>; full?: boolean }) {
  const setDone = useSetDone()
  const read = useDoneNow()(saved)
  const label = read ? 'Back on Read later' : 'Mark read'
  const icon = read ? <RotateCcw /> : <Check />
  const onClick = () => void setDone(saved, !read)
  return full ? (
    <Button variant="outline" onClick={onClick}>
      {icon} {label}
    </Button>
  ) : (
    <Button size="icon-sm" variant="ghost" onClick={onClick} aria-label={label} title={label}>
      {icon}
    </Button>
  )
}

/** Its title and text, and Mark read at the end. */
export function ArticleText({ note, article }: { note: NoteView; article: NonNullable<NoteView['article']> }) {
  useNoteOpened(note.id)
  const openLink = useOpenLink(useAllNotes().tree.notes)
  useEffect(() => {
    void markNotesSeen({ data: { notes: [{ id: note.id, hash: note.hash }], opened: true }, fetch: aside }).catch(() => {})
  }, [note.id, note.hash])

  return (
    <article className="mx-auto max-w-2xl px-5 pt-5 pb-28 md:px-8">
      <h1 className="mb-3 text-2xl leading-snug font-title [overflow-wrap:anywhere]">{note.title}</h1>
      <NoteLinkMenu s={{ openLink }}>
      <Properties body={note.body} />
      <div data-article className="md text-[17px] leading-relaxed" {...quoteAttr({ note: note.id, label: note.title })} dangerouslySetInnerHTML={{ __html: article.html }} />
      </NoteLinkMenu>
      {article.saved && (
        <div className="mt-10 flex justify-center border-t pt-6">
          <MarkRead saved={article.saved} full />
        </div>
      )}
    </article>
  )
}
