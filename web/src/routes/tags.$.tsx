import { Link, createFileRoute } from '@tanstack/react-router'
import { Hash } from 'lucide-react'
import { Empty, PaneHeader } from '#/components/PaneHeader'
import { NoteListLink } from '#/components/NoteListLink'
import { PageMenu, heldRow } from '#/components/RowMenu'
import { NoteMenu, useAllNotes } from '#/components/note-actions'
import { useTagActions } from '#/components/tag-menu'
import { getTagged } from '#/functions/notes'
import { cn } from '#/lib/utils'
import { INLINE_TAG, tagKey } from '#/lib/tags'

// One tag's notes, newest first: /tags/sport/cycling. A parent tag (#sport) holds its nested tags'
// notes too, and lists those tags on top to narrow down. Each note shows its lines that carry the
// tag (the ideas themselves, in a daily note), and its other tags.
export const Route = createFileRoute('/tags/$')({
  loader: ({ params }) => getTagged({ data: params._splat ?? '' }),
  head: ({ loaderData }) => ({ meta: [{ title: `#${loaderData?.tag ?? 'tag'} · Nocha` }] }),
  component: TagPage,
})

function TagPage() {
  const view = Route.useLoaderData()
  const menus = useAllNotes()
  if (!view) return <Empty>That isn’t a tag.</Empty>
  const { tag, nested, notes, total } = view
  return (
    <div>
      <PaneHeader title={`#${tag}`} icon={<Hash className="size-5 text-muted-foreground" />}>
        <Link to="/tags" className="text-sm text-muted-foreground hover:text-foreground">
          All tags
        </Link>
      </PaneHeader>
      <div className="max-w-4xl px-2 py-3 md:px-6">
        {nested.length > 0 && (
          <div className="mb-3 flex flex-wrap gap-1.5 px-2">
            {nested.map((t) => (
              <TagPill key={t.tag} tag={t.tag} label={`#${t.tag.slice(tag.length + 1)} ${t.count}`} />
            ))}
          </div>
        )}
        {notes.length === 0 ? (
          <Empty>No notes have #{tag} any more.</Empty>
        ) : (
          notes.map((n) => (
            <NoteMenu<HTMLDivElement> key={n.id} note={n} notes={menus}>
            {(ref, menuOpen) => (
            <div ref={ref} data-menu={menuOpen ? '' : undefined} className={cn(heldRow, 'rounded-md')}>
            <NoteListLink
              id={n.id}
              className={cn('flex flex-col gap-0.5 rounded-md px-2 py-2 transition-colors hover:bg-muted/50', n.id === menus.beside && 'bg-primary/10')}
            >
              <span className="flex items-baseline gap-2">
                <span className="truncate text-sm font-medium">{n.title}</span>
                {n.folder && <span className="truncate text-xs text-muted-foreground">{n.folder}</span>}
                <span className="ml-auto shrink-0 text-xs text-muted-foreground">{n.when}</span>
              </span>
              {n.lines.length > 0 ? (
                <ul className="flex flex-col gap-0.5 border-l-2 border-primary/20 pl-2.5 text-sm">
                  {n.lines.map((l, i) => (
                    <li key={i} className="line-clamp-3">
                      <WithTags text={l} />
                    </li>
                  ))}
                </ul>
              ) : (
                n.excerpt && <span className="truncate text-xs text-muted-foreground">{n.excerpt}</span>
              )}
              {n.tags.length > 1 && (
                <span className="flex flex-wrap gap-1 text-xs text-primary">
                  {n.tags
                    .filter((t) => tagKey(t) !== tagKey(tag))
                    .map((t) => (
                      <span key={t}>#{t}</span>
                    ))}
                </span>
              )}
            </NoteListLink>
            </div>
            )}
            </NoteMenu>
          ))
        )}
        {total > notes.length && <p className="px-2 py-3 text-xs text-muted-foreground">The {notes.length} last changed, of {total}.</p>}
      </div>
    </div>
  )
}

function TagPill({ tag, label }: { tag: string; label: string }) {
  const actions = useTagActions()
  return (
    <PageMenu title={`#${tag}`} actions={actions(tag)}>
    {(ref) => (
    <Link
      ref={ref}
      to="/tags/$"
      params={{ _splat: tag }}
      className="select-none [-webkit-touch-callout:none] rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary transition-colors hover:bg-primary/20"
    >
      {label}
    </Link>
    )}
    </PageMenu>
  )
}

/** A line with its #tags drawn as on the page (lib/tags.ts finds them). */
function WithTags({ text }: { text: string }) {
  const parts: React.ReactNode[] = []
  let last = 0
  for (const m of text.matchAll(INLINE_TAG)) {
    const at = m.index + m[1].length
    parts.push(text.slice(last, at))
    parts.push(
      <span key={at} className="rounded-full bg-primary/10 px-1 text-primary">
        #{m[2]}
      </span>,
    )
    last = at + 1 + m[2].length
  }
  parts.push(text.slice(last))
  return <>{parts}</>
}
