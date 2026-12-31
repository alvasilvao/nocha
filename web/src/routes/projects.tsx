import { ProjectMark } from '#/components/ProjectMark'
import { createFileRoute, Link, useLoaderData, useRouter } from '@tanstack/react-router'
import { MessageCircle, Plus } from 'lucide-react'
import { AgentIcon } from '#/components/AgentIcon'
import { ProjectControls } from '#/components/ProjectControls'
import { PaneHeader } from '#/components/PaneHeader'
import { askForProject } from '#/lib/ask-project'
import { openNewProject } from '#/components/SectionDialogs'
import { Button } from '#/components/ui/button'
import { channelLink } from '#/lib/channel-link'
import { noteSlug } from '#/lib/note-links'
import { noteLink } from '#/lib/note-place'
import { projectLink, type ProjectLink } from '#/lib/projects'

export const Route = createFileRoute('/projects')({
  head: () => ({ meta: [{ title: 'Projects · Nocha' }] }),
  component: Projects,
})

export function Projects() {
  const router = useRouter()
  const { projects = [], channels } = useLoaderData({ from: '__root__' })
  return (
    <div>
      <PaneHeader title="Projects" icon={<ProjectMark />}>
        <Button size="sm" variant="outline" aria-label="Ask Nocha" onClick={() => askForProject(router)}><MessageCircle /><span className="hidden sm:inline">Ask Nocha</span></Button>
        <Button size="sm" onClick={() => openNewProject()}><Plus /> New project</Button>
      </PaneHeader>
      <div className="page-column space-y-6 px-4 py-5 pb-28 text-sm md:px-6">
        {!projects.length && (
          <div className="mx-auto max-w-sm space-y-2 py-12 text-center">
            <ProjectMark className="mx-auto mb-4 size-9 text-muted-foreground" />
            <h2 className="text-lg font-semibold">Start with a folder</h2>
            <p className="text-muted-foreground">Choose a folder you already use or make a new one. Your project gets an agent and a README. You can always find it here, even if you hide its sidebar section.</p>
          </div>
        )}
        {[0, 1].map((archived) => {
          const group = projects.filter((p) => p.archived === archived).sort((a, b) => a.name.localeCompare(b.name))
          return group.length > 0 && (
            <section key={archived}>
              <h2 className="mb-2 font-semibold">{archived ? 'Archived' : 'Active'} <span className="ml-1 font-normal text-muted-foreground">{group.length}</span></h2>
              <ul className="divide-y rounded-xl border bg-card px-4">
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
    <li className="space-y-3 py-4">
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
  )
}
