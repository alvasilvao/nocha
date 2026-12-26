// A note's properties (its frontmatter) to read, where it's shown and not edited: a saved article. They look as the
// editor's do (components/frontmatter.ts). Tags and notes open as anywhere (hooks/use-open-note.ts).
import { useLoaderData } from '@tanstack/react-router'
import { noteSlug } from '#/lib/note-links'
import { propertiesOf } from '#/lib/properties'
import { cleanTag, tagPath } from '#/lib/tags'

export function Properties({ body }: { body: string }) {
  const list = propertiesOf(body)
  if (!list.length) return null
  return (
    <dl className="mb-5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 border-b pb-4 text-sm">
      {list.map(({ key, values }, i) => (
        <div key={i} className="contents">
          <dt className="text-muted-foreground">{key}</dt>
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
      <a href={tagPath(tag)} className="tag rounded-full bg-primary/10 px-2 text-primary">
        #{tag}
      </a>
    )
  if (/^https?:\/\/\S+$/i.test(value))
    return (
      <a href={value} target="_blank" rel="noopener noreferrer" className="min-w-0 truncate text-primary hover:underline" title={value}>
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
          <a key={i} href={`/notes/${noteSlug(note.id)}`} className="wikilink text-primary hover:underline">
            {shown}
          </a>
        ) : (
          shown
        )
      })}
    </span>
  )
}
