import { FolderSign } from '#/components/FolderSign'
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
      {parts.map((name, i) => {
        const path = parts.slice(0, i + 1).join('/')
        return (
          <Fragment key={path}>
            <FolderSign folder={path} first={i === 0} className="mx-0.5 size-3.5 shrink-0" />
            <Link
              to="/folders/$"
              params={{ _splat: noteSlug(path) }}
              search={{ sort }}
              // Taller to a finger than it looks.
              className={`relative before:absolute before:-inset-x-1 before:-top-3 before:-bottom-1 hover:text-foreground hover:underline ${i > 0 && i === parts.length - 1 ? 'max-w-[65%] shrink-0' : 'min-w-0'}`}
            >
              <span className="block truncate">{name}</span>
            </Link>
          </Fragment>
        )
      })}
    </span>
  )
}
