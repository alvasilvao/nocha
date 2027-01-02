import { ProjectMark } from '#/components/ProjectMark'
import { createFileRoute, Link, useLoaderData } from '@tanstack/react-router'
import { MessageCircle, PenLine, Plus } from 'lucide-react'
import { AgentIcon } from '#/components/AgentIcon'
import { ProjectControls } from '#/components/ProjectControls'
import { ProjectMenu } from '#/components/ProjectMenu'
import { heldRow } from '#/components/RowMenu'
import { PaneHeader } from '#/components/PaneHeader'
import { useNewProject } from '#/hooks/use-new-project'
import { openNewProject } from '#/components/SectionDialogs'
import { Button } from '#/components/ui/button'
import { channelLink } from '#/lib/channel-link'
import { noteSlug } from '#/lib/note-links'
import { noteLink } from '#/lib/note-place'
import { cn } from '#/lib/utils'
import { projectLink, type ProjectLink } from '#/lib/projects'

export const Route = createFileRoute('/projects')({
  head: () => ({ meta: [{ title: 'Projects · Nocha' }] }),
  component: Projects,
})

export function Projects() {
  const newProject = useNewProject()
  const { projects = [], channels, runner } = useLoaderData({ from: '__root__' })
  return (
    <div>
      <PaneHeader title="Projects" icon={<ProjectMark />}>
        {runner && <Button size="sm" variant="ghost" className="text-muted-foreground" aria-label="Set up by hand" title="Set up by hand" onClick={() => openNewProject()}><PenLine /><span className="hidden sm:inline">Set up by hand</span></Button>}
        <Button size="sm" onClick={() => newProject()}><Plus /> New project</Button>
      </PaneHeader>
      <div className="page-column space-y-6 px-4 py-5 pb-28 text-sm md:px-6">
        {!projects.length && (
          <div className="mx-auto max-w-sm space-y-2 py-12 text-center">
            <ProjectMark className="mx-auto mb-4 size-9 text-muted-foreground" />
            <h2 className="text-lg font-semibold">{runner ? 'Say what you’re working on' : 'Start with a folder'}</h2>
            <p className="text-muted-foreground">{runner ? 'Choose New project and tell Nocha about it. It proposes a setup for you to review, in a new folder or one you already use.' : 'Choose a folder you already use or make a new one.'} Your project gets an agent and a README. You can always find it here, even if you hide its sidebar section.</p>
          </div>
        )}
        {[0, 1].map((archived) => {
          const group = projects.filter((p) => p.archived === archived).sort((a, b) => a.name.localeCompare(b.name))
          return group.length > 0 && (
            <section key={archived}>
              <h2 className="mb-2 font-semibold">{archived ? 'Archived' : 'Active'} <span className="ml-1 font-normal text-muted-foreground">{group.length}</span></h2>
              <ul className="divide-y overflow-hidden rounded-xl border bg-card px-4">
                {group.map((p) => <ProjectRow key={p.id} project={p} icon={channels.find((c) => c.id === p.channel)?.dm?.icon ?? '📁'} />)}
              </ul>
            </section>
          )
        })}
      </div>
    </div>
  )
}

function ProjectRow({ project: p, icon }: { project: ProjectLink; icon: string }) {
  return (
    <ProjectMenu<HTMLLIElement> project={p}>
      {(ref, menuOpen) => (
        <li ref={ref} data-menu={menuOpen ? '' : undefined} className={cn('-mx-4 space-y-3 px-4 py-4', heldRow)}>
          <div className="flex items-start gap-3">
            <span className="text-xl"><AgentIcon icon={icon} /></span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <Link {...projectLink(p.id)} className="truncate font-semibold hover:underline">{p.name}</Link>
                <span className="select-all text-xs text-muted-foreground">/:{p.ref}</span>
              </div>
              <Link to="/folders/$" params={{ _splat: noteSlug(p.folder) }} search={{}} className="block truncate text-xs text-muted-foreground hover:underline">{p.folder}</Link>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Link {...channelLink(p.channel)} className="inline-flex items-center gap-1 font-medium hover:underline"><MessageCircle className="size-4" /> Chat</Link>
            <Link {...noteLink(p.overview)} className="hover:underline">Overview</Link>
            {p.memory && <Link {...noteLink(p.memory)} className="hover:underline">Memory</Link>}
          </div>
          <ProjectControls project={p} />
        </li>
      )}
    </ProjectMenu>
  )
}
