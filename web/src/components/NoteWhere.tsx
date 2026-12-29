import { Link } from '@tanstack/react-router'
import { FolderPath } from '#/components/FolderPath'
import type { NoteView } from '#/functions/notes'
import { noteLink } from '#/lib/note-place'
import { useChannelNamed } from '#/hooks/use-channel-named'

/** Where the note lives: its channel post, if it is one, and its folders; each a link there. */
export function NoteWhere({ note }: { note: Pick<NoteView, 'id' | 'folder' | 'post'> }) {
  const named = useChannelNamed()
  const p = note.post
  if (!p && !note.folder) return null
  return (
    <div className="flex min-w-0 items-center text-xs text-muted-foreground">
      {p && (
        <>
          <Link {...noteLink(note.id, p)} className="max-w-[60%] shrink-0 truncate hover:text-foreground hover:underline">
            {p.thread ? 'Thread in' : 'Post in'} {named(p.channel)}
          </Link>
          <span className="shrink-0 px-1">·</span>
        </>
      )}
      <FolderPath folder={note.folder} />
    </div>
  )
}
