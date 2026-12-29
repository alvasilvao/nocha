// A note's text, drawn by the editor: the one way it's shown, to write in (its page, the Journal: NoteBody in
// NoteSession.tsx) or only to read (DayText.tsx).
import { useLayoutEffect, useState } from 'react'
import type { ComponentProps } from 'react'
import type { NoteEditor as Editor } from '#/components/NoteEditor'
import { Button } from '#/components/ui/button'
import { useNoteEditor } from '#/lib/note-editor'

/** `body`: its text until the editor is here. `plain`: only that for now, laid out the same (PostEditor.tsx: a post far from the screen). */
export function NoteText({ body, plain, ...editor }: ComponentProps<typeof Editor> & { body: string; plain?: boolean }) {
  const NoteEditor = useNoteEditor()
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
          {/* Its text meanwhile, laid out as the editor will (its theme). The file's: the server has no draft. */}
          <div className="min-h-[50dvh] pb-8 text-[length:var(--body-size)] leading-normal break-words whitespace-pre-wrap [.message_&]:min-h-12 [.message_&]:pb-2">
            {body}
          </div>
        </>
      )}
    </>
  )
}
