import { Link } from '@tanstack/react-router'
import type { NoteView } from '#/functions/notes'

/** Where the note lives: its channel post (a link there), else its folder path. */
export function NoteWhere({ note }: { note: NoteView }) {
  const p = note.post
  if (p)
    return (
      <Link
        to="/c/$channel/{-$thread}"
        params={{ channel: p.channel, thread: p.thread ? String(p.id) : undefined }}
        search={p.thread ? {} : { at: p.id }}
        hash={`m${p.id}`}
        className="block truncate text-xs text-muted-foreground hover:text-foreground hover:underline"
      >
        {p.thread ? 'Thread in' : 'Post in'} #{p.channel} · {note.folder.split('/').join(' / ')}
      </Link>
    )
  if (!note.folder) return null
  return <div className="truncate text-xs text-muted-foreground">{note.folder.split('/').join(' / ')}</div>
}
