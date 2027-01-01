import { createFileRoute, Link } from '@tanstack/react-router'
import { askedIn } from '#/components/NotesPage'
import { ProjectHome } from '#/components/ProjectHome'
import { getAgents } from '#/functions/agents'
import { getProjectHome } from '#/functions/projects'
import { projectTabs, type ProjectTab } from '#/lib/projects'

export const Route = createFileRoute('/projects_/$id')({
  validateSearch: (s: Record<string, unknown>): { tab?: ProjectTab; q?: string; limit?: number } => ({
    ...(projectTabs.includes(s.tab as ProjectTab) && { tab: s.tab as ProjectTab }),
    ...(s.tab === 'conversations' && askedIn(s)),
    ...(Number.isSafeInteger(s.limit) && Number(s.limit) > 0 && { limit: Number(s.limit) }),
  }),
  loaderDeps: ({ search }) => ({ query: search.q, limit: search.limit, jobs: search.tab === 'jobs' }),
  loader: async ({ params, deps: { jobs, ...deps } }) => {
    // Only its own tab shows the jobs: reading how each one's runs went takes a while.
    const [home, agents] = await Promise.all([getProjectHome({ data: { id: Number(params.id), ...deps } }), jobs ? getAgents() : null])
    return { home, agents }
  },
  head: ({ loaderData }) => ({ meta: [{ title: (loaderData?.home?.project.name ?? 'Project') + ' · Nocha' }] }),
  component: ProjectPage,
})

function ProjectPage() {
  const { home, agents } = Route.useLoaderData()
  const { tab = 'overview', q } = Route.useSearch()
  if (!home) return <p className="p-6">Project unavailable. <Link className="underline" to="/projects">All projects</Link></p>
  return <ProjectHome key={home.project.id} home={home} agents={agents} tab={tab} query={q ?? ''} />
}
