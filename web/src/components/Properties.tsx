// A note's properties (its frontmatter) to read, where it's shown and not edited: a saved article, a note until its editor is here. They look as the
// editor's do (components/frontmatter.ts). Tags and notes open as anywhere (hooks/use-open-note.ts).
import { useLoaderData } from '@tanstack/react-router'
import { noteSlug } from '#/lib/note-links'
import { propertiesOf } from '#/lib/properties'
import { cleanTag, tagPath } from '#/lib/tags'
import { cn } from '#/lib/utils'

/** `asEditor`: laid out as the editor does, which takes its place (NoteText.tsx). */
export function Properties({ body, asEditor }: { body: string; asEditor?: boolean }) {
  const list = propertiesOf(body)
  if (!list.length) return null
  return (
    <dl className={asEditor ? 'flex flex-col gap-1 pb-3 text-[calc(0.85*var(--body-size))]' : 'mb-5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 border-b pb-4 text-sm'}>
      {list.map(({ key, values }, i) => (
        <div key={i} className={asEditor ? 'flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5' : 'contents'}>
          <dt className={cn('text-muted-foreground', asEditor && (/^tags?$/i.test(key) ? 'sr-only' : 'min-w-[6em]'))}>{key}</dt>
          <dd className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 [overflow-wrap:anywhere]">
            {values.map((v, n) => (
              <Value key={n} value={v} tag={/^tags?$/i.test(key) ? cleanTag(v) : null} />
            ))}
          </dd>
        </div>
      ))}
    </dl>
  )
}

function Value({ value, tag }: { value: string; tag: string | null }) {
  const notes = useLoaderData({ from: '__root__', select: (d) => d.notesTree.notes })
  if (tag)
    return (
      <a href={tagPath(tag)} data-tag={tag} className="tag text-link">
        #{tag}
      </a>
    )
  if (/^https?:\/\/\S+$/i.test(value))
    return (
      <a href={value} target="_blank" rel="noopener noreferrer" className="text-link min-w-0" title={value}>
        {value}
      </a>
    )
  return (
    <span>
      {value.split(/(\[\[[^\]]+\]\])/).map((part, i) => {
        const link = /^\[\[([^\]|#]+)[^\]|]*(?:\|([^\]]+))?\]\]$/.exec(part)
        if (!link) return part
        const name = link[1].trim()
        const note = notes.find((n) => n.id === name) ?? notes.find((n) => n.title === name)
        const shown = link[2] ?? name
        return note ? (
          <a key={i} href={`/notes/${noteSlug(note.id)}`} data-note={note.id} className="wikilink text-link">
            {shown}
          </a>
        ) : (
          shown
        )
      })}
    </span>
  )
}
