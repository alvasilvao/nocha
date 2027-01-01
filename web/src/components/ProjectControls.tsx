import { useRouter } from '@tanstack/react-router'
import { Archive, ArchiveRestore, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useProjectArchive, useProjectDelete } from './NewProject'
import { Button } from './ui/button'
import { changeProjectMemory, showProjectSection } from '#/functions/projects'
import { failed } from '#/lib/notice'
import type { ProjectLink } from '#/lib/projects'

export function ProjectControls({ project: p }: { project: ProjectLink }) {
  const router = useRouter()
  const archive = useProjectArchive()
  const remove = useProjectDelete()
  const [pending, setPending] = useState(false)
  const change = async (setting: 'sidebar' | 'memory') => {
    setPending(true)
    try {
      if (setting === 'sidebar') await showProjectSection({ data: { id: p.id, visible: !p.sidebar } })
      else await changeProjectMemory({ data: { id: p.id, enabled: !p.remember } })
      await router.invalidate()
    } catch (e) {
      failed(e, 'Couldn’t update ' + p.name)
    } finally {
      setPending(false)
    }
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      {!p.archived && (
        <div className="flex flex-wrap gap-x-5 gap-y-2 text-muted-foreground">
          <label className="flex items-center gap-2"><input type="checkbox" disabled={pending} checked={!!p.sidebar} onChange={() => void change('sidebar')} /> Show in sidebar</label>
          <label className="flex items-center gap-2"><input type="checkbox" disabled={pending} checked={!!p.remember} onChange={() => void change('memory')} /> Automatic memory</label>
        </div>
      )}
      <div className="flex items-center">
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => void archive(p)}>
          {p.archived ? <ArchiveRestore /> : <Archive />} {p.archived ? 'Restore' : 'Archive'}
        </Button>
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => void remove(p)}>
          <Trash2 /> Delete
        </Button>
      </div>
    </div>
  )
}
