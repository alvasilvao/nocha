// A project's Jobs tab: what its agent does on a schedule, each job as on the Agents page.
import { Link, useRouter } from '@tanstack/react-router'
import { LayoutTemplate, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { JobRow } from '#/components/agents/JobRow'
import { askNocha } from '#/components/threads/NewThread'
import type { getAgents } from '#/functions/agents'
import { agentOfDm } from '#/lib/dm'
import type { ProjectLink } from '#/lib/projects'
import { Button } from './ui/button'

export type Agents = Awaited<ReturnType<typeof getAgents>>

export function ProjectJobs({ project: p, agents: { page, now: loadedAt } }: { project: ProjectLink; agents: Agents }) {
  const router = useRouter()
  const [ticked, setTicked] = useState(0)
  // As on the Agents page: countdowns move on their own, and the data reloads every minute.
  useEffect(() => {
    const tick = setInterval(() => setTicked(Date.now()), 15_000)
    const reload = setInterval(() => void router.invalidate(), 60_000)
    return () => {
      clearInterval(tick)
      clearInterval(reload)
    }
  }, [router])
  if ('error' in page) return <p className="px-3 py-4 text-destructive">Couldn’t read the jobs: {page.error}</p>
  const agent = page.agents.find((a) => a.id === agentOfDm(p.channel))
  if (!agent) return p.agentGone ? null : <p className="px-3 py-4 text-destructive">Couldn’t read this project’s agent. Check it on the Agents page.</p>
  return (
    <div className="space-y-3">
      {p.archived ? (
        <p className="px-3 text-muted-foreground">Jobs paused by archiving resume when you restore the project.</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => askNocha(router, agent.label)}><Plus /> New job</Button>
          <Button asChild size="sm" variant="outline"><Link to="/new-job" search={{ agent: agent.id }}><LayoutTemplate /> Ideas and templates</Link></Button>
        </div>
      )}
      {agent.jobs.length ? (
        <ul className="divide-y rounded-xl border bg-card">
          {agent.jobs.map((j) => <JobRow key={j.name} j={j} agent={agent} agents={page.agents} now={Math.max(ticked, loadedAt)} />)}
        </ul>
      ) : (
        <p className="px-3 py-4 text-muted-foreground">No jobs yet. A job is something the agent does at set times, like a weekly review of this project.</p>
      )}
    </div>
  )
}
