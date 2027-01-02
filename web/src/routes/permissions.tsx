import { Link, createFileRoute } from '@tanstack/react-router'
import { ChevronLeft, Globe, NotebookText, Plug, ShieldCheck, Wrench } from 'lucide-react'
import type { ReactNode } from 'react'
import { Empty, PaneHeader } from '#/components/PaneHeader'
import { getPermissions } from '#/functions/agents'
import type { Permissions } from '#/server/agents.server'

// What agents can reach: the same for every one. All of it comes from lib/access.py (through bin/agent list), beside
// what the runs follow: nothing about access is written here. Opened from the Agents page.
export const Route = createFileRoute('/permissions')({
  loader: () => getPermissions(),
  head: () => ({ meta: [{ title: 'What agents can reach · Nocha' }] }),
  component: PermissionsPage,
})

function PermissionsPage() {
  const page = Route.useLoaderData()
  return (
    <div>
      <PaneHeader title="What agents can reach" icon={<ShieldCheck />} />
      <div className="page-column space-y-6 px-3 pt-3 pb-[30vh]">
        <Link to="/agents" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ChevronLeft className="size-4" /> Agents
        </Link>
        {'error' in page ? <Empty>Couldn't read it: {page.error}</Empty> : <Reach page={page} />}
      </div>
    </div>
  )
}

const ICONS: Record<string, ReactNode> = { notes: <NotebookText />, web: <Globe />, connectors: <Plug />, tools: <Wrench /> }

function Reach({ page }: { page: Permissions }) {
  return (
    <>
      <section className="rounded-xl border bg-card p-4">
        <h2 className="text-lg font-semibold">{page.rule}</h2>
        <p className="pt-1 text-sm text-muted-foreground">{page.why}</p>
      </section>
      <ul className="divide-y rounded-xl border bg-card text-sm">
        {page.can.map((c) => (
          <li key={c.id} className="flex items-start gap-3 p-3">
            <span className="mt-0.5 text-muted-foreground [&_svg]:size-4">{ICONS[c.id]}</span>
            <div className="min-w-0">
              <h3 className="font-medium">{c.title}</h3>
              <p className="text-muted-foreground">{c.text}</p>
            </div>
          </li>
        ))}
      </ul>
      <Points title="What no agent can reach" points={page.cant} />
      <Points title="Good to know" points={page.gaps} />
    </>
  )
}

function Points({ title, points }: { title: string; points: string[] }) {
  return (
    <section className="space-y-2">
      <h2 className="px-1 text-sm font-medium text-muted-foreground">{title}</h2>
      <ul className="list-disc space-y-1.5 rounded-xl border bg-card p-3 pl-8 text-sm">
        {points.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
    </section>
  )
}
