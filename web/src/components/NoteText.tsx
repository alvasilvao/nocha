// A note's text, drawn by the editor: the one way it's shown, to write in (its page, the Journal: NoteBody in
// NoteSession.tsx) or only to read (DayText.tsx).
import { useRouter } from '@tanstack/react-router'
import { useLayoutEffect, useState } from 'react'
import type { ComponentProps } from 'react'
import type { NoteEditor as Editor } from '#/components/NoteEditor'
import { openPressed } from '#/components/open-pressed'
import { Button } from '#/components/ui/button'
import { useNoteEditor } from '#/lib/note-editor'

/** `body`, `html`: its text until the editor is here, and that drawn by the server. `plain`: only that for now, laid out the same (PostEditor.tsx: a post far from the screen). */
export function NoteText({ body, html, plain, ...editor }: ComponentProps<typeof Editor> & { body: string; html?: string; plain?: boolean }) {
  const NoteEditor = useNoteEditor()
  const router = useRouter()
  const editing = !!NoteEditor && NoteEditor !== 'failed' && !plain
  // The text stays until its editor is drawn (both, never on the screen): with neither for a moment, a page near its
  // end got shorter, and the browser moved it up by hundreds of pixels.
  const [drawn, setDrawn] = useState(false)
  useLayoutEffect(() => setDrawn(editing), [editing])
  return (
    <>
      {NoteEditor && NoteEditor !== 'failed' && !plain && <NoteEditor {...editor} />}
      {!(editing && drawn) && (
        <>
          {NoteEditor === 'failed' && (
            <p className="mb-2 flex items-center gap-2 text-sm text-muted-foreground">
              The editor couldn’t be loaded, so this note can only be read.
              <Button size="sm" variant="outline" onClick={() => location.reload()}>
                Reload
              </Button>
            </p>
          )}
          {/* Its text meanwhile, in the elements the editor will make (server/note-html.server.ts), so nothing moves when it does.
              The file's: the server has no draft. One too long to draw at each save is its markdown. */}
          {html === undefined ? (
            <div className="min-h-[50dvh] pb-8 text-[length:var(--body-size)] leading-normal break-words whitespace-pre-wrap [.message_&]:min-h-12 [.message_&]:pb-2">{body}</div>
          ) : (
            <div onClick={(e) => openPressed(e, { router, find: editor.places?.find ?? (() => null), openLink: editor.onOpenLink })} dangerouslySetInnerHTML={{ __html: html }} />
          )}
        </>
      )}
    </>
  )
}
