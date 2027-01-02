import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { Bot, ChevronLeft, Globe, MessageCircle, NotebookText, Pencil, Settings2, ShieldCheck } from 'lucide-react'
import type { ReactNode } from 'react'
import { IconTile } from '#/components/IconTile'
import { Empty, PaneHeader } from '#/components/PaneHeader'
import { RowMenu, heldRow } from '#/components/RowMenu'
import { getPermissions } from '#/functions/agents'
import { channelLink } from '#/lib/channel-link'
import { dmChannelOf } from '#/lib/dm'
import { cn } from '#/lib/utils'
import type { DmAccess, Permissions } from '#/server/agents.server'

// What agents can reach: the rule, what each kind of run and conversation may do, and what each
// agent's DM really gets now. All of it comes from lib/access.py (through bin/agent list), which is
// also what the runs follow: nothing about access is written here. Opened from the Agents page.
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
        {'error' in page ? <Empty>Couldn't read the permissions: {page.error}</Empty> : <Rules page={page} />}
      </div>
    </div>
  )
}

function Line({ icon, name, children }: { icon: ReactNode; name: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-2">
      <dt className="flex w-32 shrink-0 whitespace-nowrap items-center gap-1.5 text-muted-foreground [&_svg]:size-4">
        {icon}
        {name}
      </dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  )
}

function Rules({ page }: { page: Permissions }) {
  const navigate = useNavigate()
  return (
    <>
      <section className="rounded-xl border bg-card p-4">
        <h2 className="text-lg font-semibold">{page.rule}</h2>
        <p className="pt-1 text-sm text-muted-foreground">{page.why}</p>
      </section>

      <section className="space-y-2">
        <h2 className="px-1 text-sm font-medium text-muted-foreground">What each one may do</h2>
        <div className="grid gap-3 md:grid-cols-2">
          {page.situations.map((s) => (
            <div key={s.id} className="rounded-xl border bg-card p-3 text-sm">
              <h3 className="font-semibold">{s.title}</h3>
              <p className="pb-2 text-muted-foreground">{s.what}</p>
              <dl className="space-y-1.5">
                <Line icon={<NotebookText />} name="Reads notes">{s.reads}</Line>
                <Line icon={<Globe />} name="Web">{s.web}</Line>
                <Line icon={<Pencil />} name="Writes notes">{s.writes}</Line>
                <Line icon={<Settings2 />} name="Changes jobs">{s.jobs}</Line>
              </dl>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="px-1 text-sm font-medium text-muted-foreground">Your agents, in direct messages and when you tag them</h2>
        <ul className="divide-y rounded-xl border bg-card">
          {page.agents.map((a) => (
            <RowMenu<HTMLLIElement>
              key={a.id}
              model={{
                title: `${a.icon} ${a.label}`,
                actions: [
                  { label: 'DM', icon: <MessageCircle />, onSelect: () => void navigate(channelLink(dmChannelOf(a.id))) },
                  { label: 'Show on the Agents page', icon: <Bot />, onSelect: () => void navigate({ to: '/agents', hash: `agent-${a.id}` }) },
                ],
                remind: null,
              }}
            >
            {(ref, menuOpen) => (
            <li ref={ref} data-menu={menuOpen ? '' : undefined} className={cn(heldRow, 'flex items-start gap-3 p-3 text-sm')}>
              <IconTile icon={a.icon} seed={a.id} size="sm" />
              <div className="min-w-0">
                <h3 className="font-medium">{a.label}</h3>
                <p className="text-muted-foreground">{a.dm ? dmText(a.dm) : `It can't answer: ${a.limitsError}`}</p>
              </div>
            </li>
            )}
            </RowMenu>
          ))}
        </ul>
        <p className="px-1 text-sm text-muted-foreground">
          It's the same in each agent's jobs, unless a job has less. Change it with Edit on the <Link to="/agents" className="text-primary underline">Agents page</Link>. Each
          job's own access is on its row there.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="px-1 text-sm font-medium text-muted-foreground">Good to know</h2>
        <ul className="list-disc space-y-1.5 rounded-xl border bg-card p-3 pl-8 text-sm">
          {page.gaps.map((g) => <li key={g}>{g}</li>)}
        </ul>
      </section>
    </>
  )
}

/** "Has the web. Reads only Study/. Writes only in its own DM folder." */
function dmText(dm: DmAccess) {
  const reads = dm.all_notes ? 'Reads all your notes.' : dm.reads ? `Reads only ${dm.reads} and its own DM folder.` : 'Reads none of your notes but its own DM folder.'
  const writes = dm.writes === 'all your notes' ? 'Writes where your notes’ rules allow.' : dm.writes ? `Writes in ${dm.writes} and its own DM folder.` : 'Writes only in its own DM folder.'
  return `${dm.web ? 'Has the web.' : 'No web.'} ${reads} ${writes}`
}
