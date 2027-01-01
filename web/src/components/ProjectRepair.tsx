// What to do when a project's folder was moved outside Nocha, its overview is gone or its agent was deleted.
import { useLoaderData, useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import { repairProject } from '#/functions/projects'
import { agentOfDm } from '#/lib/dm'
import { failed } from '#/lib/notice'
import type { Home } from './ProjectHome'
import { Button } from './ui/button'
import { SearchSelect } from './ui/search-select'

function useRepair() {
  const router = useRouter()
  const [pending, setPending] = useState(false)
  const repair = async (data: Parameters<typeof repairProject>[0]['data']) => {
    setPending(true)
    try {
      await repairProject({ data })
      await router.invalidate()
    } catch (e) {
      failed(e, 'Couldn’t repair the project')
    } finally {
      setPending(false)
    }
  }
  return { pending, repair }
}

const box = 'space-y-3 rounded-xl border bg-card p-4'

export function ProjectRepair({ home }: { home: Home }) {
  const { project: p, problems } = home
  const { pending, repair } = useRepair()
  return (
    <>
      {problems.folderGone && <MissingFolder home={home} pending={pending} choose={(folder) => void repair({ id: p.id, folder })} />}
      {p.agentGone && (
        <section className={box}>
          <p><b>This project’s agent was deleted.</b> Make it again to carry on the same conversations. It can read the project folder{p.remember ? ' and edit it' : ''}, without the web. You can change that, and its instructions, in Settings. Jobs it had stay with Nocha.</p>
          <Button size="sm" disabled={pending} onClick={() => void repair({ id: p.id, agent: true })}>Make @{agentOfDm(p.channel)} again</Button>
        </section>
      )}
    </>
  )
}

function MissingFolder({ home, pending, choose }: { home: Home; pending: boolean; choose: (folder: string) => void }) {
  const { project: p, problems } = home
  const { notesTree, projects } = useLoaderData({ from: '__root__' })
  const [folder, setFolder] = useState(problems.moved)
  const options = notesTree.folders.filter((f) => !projects?.some((other) => other.folder === f) &&
    !notesTree.channels.some((c) => f === c.folder || f.startsWith(c.folder + '/')))
  return (
    <section className={box}>
      <p><b>{p.folder} isn’t there any more.</b> If you moved or renamed it outside Nocha, choose where it is now. The project’s agent and its jobs get access to that folder instead. If you deleted it, look in Trash.</p>
      <div className="flex flex-wrap items-center gap-2">
        <SearchSelect label="Project folder" value={folder} onChange={setFolder} className="min-w-48 flex-1 justify-between border"
          options={[{ value: '', label: 'Choose a folder' }, ...options.map((f) => ({ value: f, label: f }))]} />
        <Button size="sm" disabled={pending || !folder} onClick={() => choose(folder)}>Use this folder</Button>
      </div>
    </section>
  )
}

export function OverviewPick({ home }: { home: Home }) {
  const { project: p, notes } = home
  const { pending, repair } = useRepair()
  const inside = (id: string) => id.slice(p.folder.length + 1)
  const ids = notes.map((n) => n.id).filter((id) => id !== p.memory).sort()
  return (
    <div className="space-y-1">
      <p>Overview note</p>
      <SearchSelect label="Overview note" value={p.overview} disabled={pending} className="w-full justify-between border"
        onChange={(overview) => void repair({ id: p.id, overview })}
        options={[...(ids.includes(p.overview) ? [] : [{ value: p.overview, label: inside(p.overview) + ' (missing)' }]), ...ids.map((id) => ({ value: id, label: inside(id) }))]} />
    </div>
  )
}
