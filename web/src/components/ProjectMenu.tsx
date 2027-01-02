// A project's menu (a long-press or a right-click), the same on Projects and on its row in the side panel.
import { Archive, ArchiveRestore, Trash2 } from 'lucide-react'
import { useProjectArchive, useProjectDelete } from './NewProject'
import { hrefActions, RowMenu } from './RowMenu'
import type { ProjectLink } from '#/lib/projects'

export function ProjectMenu<T extends HTMLElement>({ project: p, children }: { project: ProjectLink; children: React.ComponentProps<typeof RowMenu<T>>['children'] }) {
  const archive = useProjectArchive()
  const remove = useProjectDelete()
  return (
    <RowMenu<T>
      model={{
        title: p.name,
        actions: [
          ...hrefActions('/projects/' + p.id),
          { label: p.archived ? 'Restore project…' : 'Archive project…', icon: p.archived ? <ArchiveRestore /> : <Archive />, onSelect: () => void archive(p) },
          { label: 'Delete project…', icon: <Trash2 />, destructive: true, onSelect: () => void remove(p) },
        ],
        remind: null,
      }}
    >
      {children}
    </RowMenu>
  )
}
