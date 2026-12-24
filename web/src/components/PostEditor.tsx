// One of my own posts (the Journal) in its channel: the post is its note's editor, always, as a note page
// is. It's the note page's editing as it is (components/NoteSession.tsx): the same autosave,
// draft, conflict box, mic (its Insert goes here; on a phone, the floating mic) and keyboard rule. My edits
// never make a post unread. (Posts by jobs are read-only in channels.)
//
// One post is active at a time, the one last written in (my latest to start with): only it takes the mic's Insert.
import { NoteBody, STATUS_TEXT, canAutoFocus, useNoteSession } from '#/components/NoteSession'
import { cn } from '#/lib/utils'
import { AttachButton } from '#/components/AttachButton'
import { FloatingMic } from '#/components/FloatingMic'

/** Sent with a note id when a post becomes the active one (written in). */
export const POST_EDITOR_OPEN = 'post-editor-open'
const activatePost = (noteId: string) => window.dispatchEvent(new CustomEvent(POST_EDITOR_OPEN, { detail: noteId }))

export function PostEditor({
  noteId,
  body,
  hash,
  at,
  active,
  autoFocus,
}: {
  noteId: string
  body: string
  hash: string
  at: number
  active: boolean
  autoFocus: boolean // today's note, opened to write in (not on a phone: tap the text, as on a note)
}) {
  const s = useNoteSession({ id: noteId, title: noteId.slice(noteId.lastIndexOf('/') + 1), body, hash, at }, { voice: active })
  return (
    <div className="mt-1" onFocusCapture={() => !active && activatePost(noteId)}>
      {active && <FloatingMic />}
      <NoteBody s={s} onEscape={() => (document.activeElement as HTMLElement | null)?.blur()} autoFocus={autoFocus && canAutoFocus()} />
      {active && (
        <div className="mt-1.5 flex items-center justify-end gap-2">
          <AttachButton onFiles={(files) => s.editor.current?.addFiles?.(files)} />
          <span className={cn('text-xs text-muted-foreground tabular-nums', s.status === 'error' && 'text-destructive')} aria-live="polite">
            {STATUS_TEXT[s.status]}
          </span>
        </div>
      )}
    </div>
  )
}
