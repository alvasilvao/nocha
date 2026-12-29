// One of my own posts (the Journal) in its channel: the post is its note's editor, always, as a note page
// is. It's the note page's editing as it is (components/NoteSession.tsx): the same autosave,
// draft, conflict box, mic (its Insert goes here; on a phone, the floating mic) and keyboard rule. My edits
// never make a post unread. (Posts by jobs are read-only in channels.)
//
// One post is active at a time, the one last written in (my latest to start with): only it takes the mic's Insert.
import { NoteBody, STATUS_TEXT, canAutoFocus, useNoteSession } from '#/components/NoteSession'
import { useRef, useState } from 'react'
import { useNear } from '#/hooks/use-near'
import { cn } from '#/lib/utils'
import { AttachButton } from '#/components/AttachButton'
import { CaptureButton } from '#/components/CaptureButton'
import { FloatingMic } from '#/components/FloatingMic'

/** Sent with a note id when a post becomes the active one (written in). */
export const POST_EDITOR_OPEN = 'post-editor-open'
const activatePost = (noteId: string) => window.dispatchEvent(new CustomEvent(POST_EDITOR_OPEN, { detail: noteId }))

export function PostEditor({
  noteId,
  body,
  html,
  drawn,
  hash,
  at,
  active,
  autoFocus,
}: {
  noteId: string
  body: string
  html?: string
  drawn?: Record<string, string>
  hash: string
  at: number
  active: boolean
  autoFocus: boolean // today's note, opened to write in (not on a phone: tap the text, as on a note)
}) {
  const s = useNoteSession({ id: noteId, title: noteId.slice(noteId.lastIndexOf('/') + 1), body, html, drawn, hash, at }, { voice: active })
  // A channel holds up to 100 posts, and an editor each stops the page for seconds: one gets its editor when it
  // comes near the screen, or needs it (it's the active one, or has text to save or choose).
  const box = useRef<HTMLDivElement>(null)
  const near = useNear(box)
  const [shown, setShown] = useState(false)
  const wanted = near || active || autoFocus || s.status !== 'saved' || !!s.conflict
  if (wanted && !shown) setShown(true)
  return (
    <div ref={box} className="mt-1" onFocusCapture={() => !active && activatePost(noteId)}>
      {active && <FloatingMic />}
      <NoteBody s={s} onEscape={() => (document.activeElement as HTMLElement | null)?.blur()} autoFocus={autoFocus && canAutoFocus()} plain={!shown && !wanted} shortQuotes />
      {active && (
        // On a phone at the left: the floating mic is at the right.
        <div className="mt-1.5 flex items-center justify-end gap-2 max-md:flex-row-reverse">
          <AttachButton onFiles={(files) => s.editor.current?.addFiles?.(files)} />
          <CaptureButton target={s.voiceTarget} className="max-md:hidden" />
          <span className={cn('text-xs text-muted-foreground tabular-nums', s.status === 'error' && 'text-destructive')} aria-live="polite">
            {STATUS_TEXT[s.status]}
          </span>
        </div>
      )}
    </div>
  )
}
