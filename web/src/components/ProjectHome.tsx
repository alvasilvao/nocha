import { Link, useRouter } from '@tanstack/react-router'
import { Copy, Folder, MessageCirclePlus, Pencil } from 'lucide-react'
import { useState } from 'react'
import { AgentIcon } from './AgentIcon'
import { PaneHeader } from './PaneHeader'
import { FindBar, useFindBox } from './NotesPage'
import { ProjectJobs, type Agents } from './ProjectJobs'
import { OverviewPick, ProjectRepair } from './ProjectRepair'
import { ProjectSettingsForm } from './ProjectSettingsForm'
import { tickTodo } from './todo-changes'
import { projectLink, projectTabs, type ProjectTab } from '#/lib/projects'
import { channelLink, NEW_THREAD } from '#/lib/channel-link'
import { noteLink } from '#/lib/note-place'
import { noteSlug } from '#/lib/note-links'
import { copy } from '#/lib/copy'
import { cn } from '#/lib/utils'
import type { getProjectHome } from '#/functions/projects'

export type Home = NonNullable<Awaited<ReturnType<typeof getProjectHome>>>
const labels = { overview: 'Overview', conversations: 'Conversations', jobs: 'Jobs', notes: 'Notes', todos: 'To-dos', settings: 'Settings' }
const row = 'block min-w-0 rounded-lg px-3 py-2.5 hover:bg-accent'
const empty = 'px-3 py-4 text-muted-foreground'

export function ProjectHome({ home, agents = null, tab, query }: { home: Home; /** Read for the Jobs tab. */ agents?: Agents | null; tab: ProjectTab; query: string }) {
  const { project: p, settings, todos, conversations, notes, overview, posts } = home
  const heading = (to: ProjectTab, text: string) => (
    <div className="mb-1 flex items-center justify-between px-3">
      <h3 className="font-semibold">{text}</h3>
      <Link {...projectLink(p.id, to)} className="text-xs text-muted-foreground hover:underline">View all</Link>
    </div>
  )
  return (
    <div>
      <PaneHeader title={p.name} icon={<AgentIcon icon={settings?.icon ?? '📁'} />}>
        <Link to="/projects" className="text-sm text-muted-foreground hover:underline">All projects</Link>
      </PaneHeader>
      <div className="page-column space-y-5 px-3 pt-4 pb-28 text-sm md:px-6">
        <div className="flex flex-wrap items-center gap-3">
          <Link to="/folders/$" params={{ _splat: noteSlug(p.folder) }} search={{}} className="flex min-w-0 items-center gap-1.5 text-muted-foreground hover:underline">
            <Folder className="size-4 shrink-0" /><span className="truncate">{p.folder}</span>
          </Link>
          <button type="button" className="inline-flex items-center gap-1 text-muted-foreground hover:underline"
            title="Copy project reference" onClick={() => void copy('/:' + p.ref, 'Project reference')}>
            /:{p.ref}<Copy className="size-3" />
          </button>
          {p.memory && <Link {...noteLink(p.memory)} className="hover:underline">Memory</Link>}
          {p.archived ? <span className="ml-auto">Archived</span> : settings && (
            <Link {...channelLink(p.channel, NEW_THREAD)} className="ml-auto inline-flex items-center gap-2 rounded-md bg-primary px-3 py-2 font-medium text-primary-foreground hover:opacity-90">
              <MessageCirclePlus className="size-4" /> New conversation
            </Link>
          )}
        </div>
        <ProjectRepair home={home} />
        <nav aria-label="Project" className="flex gap-1 overflow-x-auto border-b">
          {projectTabs.map((t) => (
            <Link key={t} {...projectLink(p.id, t)} aria-current={tab === t ? 'page' : undefined}
              className={cn('shrink-0 border-b-2 px-2 py-2 font-medium', tab === t ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}>
              {labels[t]}{t === 'todos' && todos.length > 0 ? ' ' + todos.length : ''}
            </Link>
          ))}
        </nav>
        {tab === 'overview' && (
          <>
            <section className="rounded-xl border bg-card p-4">
              {overview !== null ? (
                <>
                  <Link {...noteLink(p.overview)} className="float-right ml-3 inline-flex items-center gap-1 text-xs text-muted-foreground hover:underline"><Pencil className="size-3" /> Edit overview</Link>
                  <div className="md max-h-80 overflow-y-auto" dangerouslySetInnerHTML={{ __html: overview }} />
                </>
              ) : (
                <div className="space-y-3">
                  <p>The overview note is missing. Check Trash{notes.length > 0 && ', or choose another note'}.</p>
                  {notes.length > 0 && <OverviewPick home={home} />}
                </div>
              )}
            </section>
            <section>{heading('conversations', 'Recent conversations')}<Conversations rows={conversations.rows.slice(0, 3)} /></section>
            {posts.length > 0 && <section>{heading('jobs', 'Latest from its jobs')}<Conversations rows={posts.slice(0, 3)} /></section>}
            <section>{heading('todos', 'Open to-dos')}<Tasks items={todos.slice(0, 5)} /></section>
            <section>{heading('notes', 'Recently changed notes')}<Notes items={notes.slice(0, 5)} /></section>
          </>
        )}
        {tab === 'conversations' && <ConversationSearch home={home} query={query} />}
        {tab === 'jobs' && (
          <>
            {agents && <ProjectJobs project={p} agents={agents} />}
            {posts.length > 0 && <section><h3 className="mb-1 px-3 font-semibold">Latest posts</h3><Conversations rows={posts} /></section>}
          </>
        )}
        {tab === 'todos' && <Tasks items={todos} />}
        {tab === 'notes' && <Notes items={notes} />}
        {tab === 'settings' && <ProjectSettingsForm home={home} />}
      </div>
    </div>
  )
}

function ConversationSearch({ home, query }: { home: Home; query: string }) {
  const [q, setQ] = useFindBox(String(home.project.id), query)
  const { rows, more } = home.conversations
  return (
    <div className="space-y-3">
      <FindBar q={q} setQ={setQ} placeholder="Search conversations and replies" />
      {query && !rows.length ? <p className={empty}>No conversations match.</p> : <Conversations rows={rows} />}
      {more && <Link {...projectLink(home.project.id)} search={{ tab: 'conversations', q: query, limit: rows.length + 50 }} resetScroll={false} className="block p-3 text-center hover:underline">Show more</Link>}
    </div>
  )
}

function Conversations({ rows }: { rows: Omit<Home['conversations']['rows'][number], 'replies'>[] }) {
  if (!rows.length) return <p className={empty}>No conversations yet.</p>
  return rows.map((c) => (
    <Link key={c.id} {...channelLink(c.channel, c.id)} className={row}>
      <div className="flex items-center gap-2"><span className="flex-1 truncate font-medium">{c.title}</span><span className="text-xs text-muted-foreground">{c.when}</span></div>
      {c.last && <p className="truncate text-muted-foreground">{c.last}</p>}
    </Link>
  ))
}

function Notes({ items }: { items: Home['notes'] }) {
  if (!items.length) return <p className={empty}>No notes in this folder.</p>
  return items.map((n) => (
    <Link key={n.id} {...noteLink(n.id)} className={row}>
      <div className="flex items-center gap-2"><span className="flex-1 truncate font-medium">{n.title}</span><span className="text-xs text-muted-foreground">{n.when}</span></div>
      <p className="truncate text-muted-foreground">{n.excerpt || n.id}</p>
    </Link>
  ))
}

function Tasks({ items }: { items: Home['todos'] }) {
  const router = useRouter()
  const [pending, setPending] = useState(false)
  if (!items.length) return <p className={empty}>No open to-dos. Add a checkbox in any project note to see it here.</p>
  return items.map((t) => (
    <div key={t.noteId + ':' + t.line} className="flex items-start gap-3 px-3 py-2">
      <input type="checkbox" className="mt-1 size-4 shrink-0" aria-label={'Complete ' + t.text} checked={false} disabled={pending}
        onChange={() => { setPending(true); void tickTodo(router, t, true).finally(() => setPending(false)) }} />
      <Link {...noteLink(t.noteId)} className="min-w-0 flex-1 hover:underline">
        <span className="break-words">{t.text}</span>
        <span className="block truncate text-xs text-muted-foreground">{t.due && t.due + ' · '}{t.noteId}</span>
      </Link>
    </div>
  ))
}
