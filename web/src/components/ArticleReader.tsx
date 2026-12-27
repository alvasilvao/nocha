// A saved article (Read later), to read: its title, properties and text. The note itself, in
// markdown, is behind Edit (?edit on the same address).
import { Link } from '@tanstack/react-router'
import { ExternalLink, Pencil } from 'lucide-react'
import { useEffect } from 'react'
import { AskAboutNote } from '#/components/AskButton'
import { ExitFull } from '#/components/ExitFull'
import { NoteListBack } from '#/components/NoteListBack'
import { Properties } from '#/components/Properties'
import { Button } from '#/components/ui/button'
import { markNotesSeen } from '#/functions/notes'
import { aside } from '#/lib/server-fetch'
import type { NoteView } from '#/functions/notes'
import { useNoteOpened } from '#/hooks/use-note-opened'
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

/** Its title and text. */
export function ArticleText({ note, article }: { note: NoteView; article: NonNullable<NoteView['article']> }) {
  useNoteOpened(note.id)
  useEffect(() => {
    void markNotesSeen({ data: { notes: [{ id: note.id, hash: note.hash }], opened: true }, fetch: aside }).catch(() => {})
  }, [note.id, note.hash])

  return (
    <article className="mx-auto max-w-2xl px-5 pt-5 pb-28 md:px-8">
      <h1 className="mb-3 text-2xl leading-snug font-title [overflow-wrap:anywhere]">{note.title}</h1>
      <Properties body={note.body} />
      <div className="md text-[17px] leading-relaxed" {...quoteAttr({ note: note.id, label: note.title })} dangerouslySetInnerHTML={{ __html: article.html }} />
    </article>
  )
}
