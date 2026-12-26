// The notes' pages in the side panel: Recent, Starred, All notes and Tags.
import { Link, useLocation } from '@tanstack/react-router'
import { FilePlus, Folder, FolderPlus, History, Star, Tag } from 'lucide-react'
import type { MenuAction } from '#/components/MessageMenu'
import { PageMenu } from '#/components/RowMenu'
import { SectionHead } from '#/components/SectionHead'
import { useNotes } from '#/components/note-actions'
import { goKey } from '#/lib/go-keys'
import type { Tree } from '#/components/note-actions'
import { rowMenuLook, sidebarIcon, sidebarRow } from '#/components/sidebar-styles'
import { Collapsible, CollapsibleContent } from '#/components/ui/collapsible'
import type { Star as StarRef } from '#/functions/sidebar'
import { cn } from '#/lib/utils'
import { useParts } from '#/styles'

/** `onPost`: the note open is a channel's post, whose channel is lit instead of All notes. */
export function PanelNotes({ tree, stars, onPost }: { tree: Tree; stars: StarRef[]; onPost: boolean }) {
  const ui = useParts()
  const { actions } = useNotes(tree, stars)
  // The names in line with the Journal's and the channels'.
  const row = cn(sidebarRow, ui.panelLink, rowMenuLook, 'md:gap-1.5')
  const inNotes = useLocation({ select: (l) => /^\/(notes|folders)(\/|$)/.test(l.pathname) })
  const newNote: MenuAction = { label: 'New note', icon: <FilePlus />, onSelect: () => actions.newNote('') }
  const making = [newNote, { label: 'New folder…', icon: <FolderPlus />, onSelect: () => actions.newFolder('') }]
  return (
    <Collapsible defaultOpen>
      <SectionHead name="Notes" actions={making} />
      <CollapsibleContent>
        <PageMenu title="Recent" actions={[newNote]}>
          {(ref, menuOpen) => (
            <Link ref={ref} to="/recent" data-go={goKey('/recent')} data-menu={menuOpen ? '' : undefined} className={row}>
              <History className={sidebarIcon} />
              <span className="flex-1 truncate">Recent</span>
            </Link>
          )}
        </PageMenu>
        <PageMenu title="Starred">
          {(ref, menuOpen) => (
            <Link ref={ref} to="/starred" data-go={goKey('/starred')} data-menu={menuOpen ? '' : undefined} className={row}>
              <Star className={sidebarIcon} />
              <span className="flex-1 truncate">Starred</span>
            </Link>
          )}
        </PageMenu>
        {/* The explorer. Lit by hand: on a note's page too, unless it's a channel's post. */}
        <PageMenu title="All notes" actions={making}>
          {(ref, menuOpen) => (
            <Link ref={ref} to="/folders/$" data-go={goKey('/folders')} params={{ _splat: '' }} search={{}} activeProps={{ 'data-status': undefined }} data-menu={menuOpen ? '' : undefined} className={cn(row, inNotes && !onPost && ui.panelLinkOn)}>
              <Folder className={sidebarIcon} />
              <span className="flex-1 truncate">All notes</span>
            </Link>
          )}
        </PageMenu>
        <PageMenu title="Tags">
          {(ref, menuOpen) => (
            <Link ref={ref} to="/tags" data-go={goKey('/tags')} data-menu={menuOpen ? '' : undefined} className={row}>
              <Tag className={sidebarIcon} />
              <span className="flex-1 truncate">Tags</span>
            </Link>
          )}
        </PageMenu>
      </CollapsibleContent>
    </Collapsible>
  )
}
