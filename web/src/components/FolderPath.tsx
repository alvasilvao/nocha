import { Link } from '@tanstack/react-router'
import { Fragment } from 'react'
import { noteSlug } from '#/lib/note-links'
import type { FolderSort } from '#/functions/notes'

/**
 * A folder's path, each part a link to that folder's page (routes/folders.$.tsx). Where it doesn't fit, the
 * folders above give way first: the last one says the most. `sort`: the order the pages are in.
 */
export function FolderPath({ folder, sort }: { folder: string; sort?: FolderSort }) {
  const parts = folder.split('/')
  return (
    <span className="flex min-w-0 flex-1 items-center text-xs text-muted-foreground">
      {parts.map((name, i) => (
        <Fragment key={i}>
          {i > 0 && <span className="shrink-0 px-1 opacity-60">/</span>}
          <Link
            to="/folders/$"
            params={{ _splat: noteSlug(parts.slice(0, i + 1).join('/')) }}
            search={{ sort }}
            // Taller to a finger than it looks.
            className={`relative before:absolute before:-inset-x-1 before:-top-3 before:-bottom-1 hover:text-foreground hover:underline ${i > 0 && i === parts.length - 1 ? 'max-w-[65%] shrink-0' : 'min-w-0'}`}
          >
            <span className="block truncate">{name}</span>
          </Link>
        </Fragment>
      ))}
    </span>
  )
}
