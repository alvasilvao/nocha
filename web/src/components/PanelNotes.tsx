// The notes' pages in the side panel: Recent, Starred and All notes (its tags too).
import { Link, useLocation } from '@tanstack/react-router'
import { FilePlus, FolderPlus, History } from 'lucide-react'
import { StarredMark } from '#/components/place-marks'
import type { MenuAction } from '#/components/MessageMenu'
import { PageMenu } from '#/components/RowMenu'
import { dropLook, useRowDrop } from '#/components/panel-drag'
import { SectionHead } from '#/components/SectionHead'
import { AllNotesMark } from '#/components/AllNotesMark'
import { useNotes } from '#/components/note-actions'
import { goKey } from '#/lib/go-keys'
import type { Tree } from '#/components/note-actions'
import { rowMenuLook, sectionRows, sidebarIcon, sidebarRow } from '#/components/sidebar-styles'
import { Collapsible, CollapsibleContent } from '#/components/ui/collapsible'
import type { Star as StarRef } from '#/functions/sidebar'
import { cn } from '#/lib/utils'
import { useParts } from '#/styles'

/** `onPost`: the note open is a channel's post, whose channel is lit instead of All notes. */
export function PanelNotes({ tree, stars, onPost }: { tree: Tree; stars: StarRef[]; onPost: boolean }) {
  const ui = useParts()
  const { actions } = useNotes(tree, stars)
  // Dropped on Starred: it's starred. The only place for the first channel, whose section isn't there yet.
  const { over, drop } = useRowDrop('starred', [], stars)
  // The names in line with the Journal's and the channels'.
  const row = cn(sidebarRow, ui.panelLink, rowMenuLook, 'md:gap-1.5')
  const inNotes = useLocation({ select: (l) => /^\/(notes|folders|tags)(\/|$)/.test(l.pathname) })
  const newNote: MenuAction = { label: 'New note', icon: <FilePlus />, onSelect: () => actions.newNote('') }
  const making = [newNote, { label: 'New folder…', icon: <FolderPlus />, onSelect: () => actions.newFolder('') }]
  return (
    <Collapsible defaultOpen>
      <SectionHead name="Notes" actions={making} />
      <CollapsibleContent className={sectionRows}>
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
            <Link ref={ref} {...drop} to="/starred" data-go={goKey('/starred')} data-menu={menuOpen ? '' : undefined} className={cn(row, over && dropLook)}>
              <StarredMark className={sidebarIcon} />
              <span className="flex-1 truncate">Starred</span>
            </Link>
          )}
        </PageMenu>
        {/* The explorer. Lit by hand: on its tags and a note's page too, unless it's a channel's post. */}
        <PageMenu title="All notes" actions={making}>
          {(ref, menuOpen) => (
            <Link ref={ref} to="/folders/$" data-go={goKey('/folders')} params={{ _splat: '' }} search={{}} activeProps={{ 'data-status': undefined }} data-menu={menuOpen ? '' : undefined} className={cn(row, inNotes && !onPost && ui.panelLinkOn)}>
              <AllNotesMark className={sidebarIcon} />
              <span className="flex-1 truncate">All notes</span>
            </Link>
          )}
        </PageMenu>
      </CollapsibleContent>
    </Collapsible>
  )
}
