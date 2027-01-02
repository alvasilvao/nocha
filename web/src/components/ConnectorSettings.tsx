// Settings → Connectors: services a job can use (MCP servers), which of their tools, and which jobs and agents have them, or the web.
import { Link, useRouter } from '@tanstack/react-router'
import { ExternalLink, Globe, Loader2, Plug, RefreshCw, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { askConfirm } from '#/components/Ask'
import { askNocha } from '#/components/threads/NewThread'
import { Body, Group, Row } from '#/components/settings/parts'
import { Button } from '#/components/ui/button'
import { addNewConnector, connectService, forgetConnector, getConnectors, getSignInSaid, getWhoUses, readConnectorAgain, setConnectorTools } from '#/functions/connectors'
import type { Connector } from '#/functions/connectors'
import { SERVICES } from '#/lib/connector-services'
import type { Service } from '#/lib/connector-services'
import { backgroundFailed, failed } from '#/lib/notice'
import type { Users } from '#/lib/reach'

const hostOf = (url: string) => (URL.canParse(url) ? new URL(url).host : url)
const field = 'field h-9 w-full px-3 text-sm'
const NOBODY: Users = { jobs: [], agents: [], dms: [] }

export function ConnectorSettings() {
  const [list, setList] = useState<Connector[] | null>(null)
  const [uses, setUses] = useState<Awaited<ReturnType<typeof getWhoUses>> | null>(null)
  const [form, setForm] = useState({ name: '', url: '', key: '' })
  const [busy, setBusy] = useState<string | null>(null)
  // The service whose key is being pasted.
  const [pasting, setPasting] = useState<string | null>(null)
  useEffect(() => {
    getConnectors().then(setList, (e: unknown) => backgroundFailed(e, "Couldn't read your connectors"))
    getWhoUses().then(setUses, (e: unknown) => backgroundFailed(e, "Couldn't read who uses them"))
    if (window.location.hash !== '#back') return
    // Back from a service's page.
    window.history.replaceState(window.history.state, '', window.location.pathname)
    getSignInSaid().then(
      (said) => said && (said.ok ? toast.success(said.text) : toast.error(`Couldn't connect it: ${said.text}`)),
      () => {},
    )
  }, [])
  const run = async (what: string, job: () => Promise<unknown>, orElse: string) => {
    setBusy(what)
    try {
      await job()
    } catch (e) {
      failed(e, orElse)
    } finally {
      setBusy(null)
    }
  }
  const put = (c: Connector) => setList((l) => ((l ?? []).some((x) => x.id === c.id) ? l!.map((x) => (x.id === c.id ? c : x)) : [...(l ?? []), c]))
  /** With a key, added; without, the service's page when it has one. */
  const add = (what: string, to: { id: string } | { name: string; url: string; key?: string }, done?: () => void) =>
    run(
      what,
      async () => {
        if ('key' in to && to.key?.trim()) put(await addNewConnector({ data: { name: to.name, url: to.url, key: to.key } }))
        else {
          const r = await connectService({ data: { origin: window.location.origin, ...('id' in to ? { id: to.id } : { name: to.name, url: to.url }) } })
          if ('page' in r) return window.location.assign(r.page)
          put(r.connector)
        }
        done?.()
      },
      "Couldn't connect it",
    )
  const remove = async (c: Connector) => {
    const using = uses?.connectors[c.id]?.jobs.map((j) => j.label) ?? []
    const ok = await askConfirm({
      title: `Remove ${c.name}?`,
      body: `Nocha forgets its ${c.signedIn ? 'sign-in' : 'key'}.${using.length ? ` ${using.join(', ')} ${using.length === 1 ? 'uses it and stops' : 'use it and stop'}, saying why in ~alerts, until you add it again under the same name.` : ' No job uses it.'}`,
      action: 'Remove',
    })
    if (ok)
      void run(
        c.id,
        async () => {
          await forgetConnector({ data: c.id })
          setList((l) => (l ?? []).filter((x) => x.id !== c.id))
        },
        "Couldn't remove it",
      )
  }
  const left = SERVICES.filter((s) => !list?.some((c) => c.name.toLowerCase() === s.name.toLowerCase()))
  return (
    <>
      {list?.map((c) => (
        <Group key={c.id} title={c.name}>
          <Row
            before={<Plug className="size-4 text-muted-foreground" />}
            label={hostOf(c.url)}
            hint={c.lost ? <span className="text-destructive">Its sign-in is over: jobs can’t use it until you sign in again</span> : c.signedIn ? 'Signed in' : c.hasKey ? 'With a key' : 'Needs no key'}
          >
            {c.signedIn && (
              <Button variant={c.lost ? 'default' : 'ghost'} size="sm" disabled={busy !== null} onClick={() => void add(c.id, { id: c.id })}>
                Sign in again
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Read ${c.name}’s tools again`}
              title="Read its tools again"
              disabled={busy !== null}
              onClick={() => void run(c.id, async () => put(await readConnectorAgain({ data: c.id })), "Couldn't read its tools")}
            >
              <RefreshCw className={busy === c.id ? 'animate-spin' : ''} />
            </Button>
            <Button variant="ghost" size="icon-sm" aria-label={`Remove ${c.name}`} title="Remove" disabled={busy !== null} onClick={() => void remove(c)}>
              <Trash2 />
            </Button>
          </Row>
          {uses && <UsedBy what={c.name} users={uses.connectors[c.id] ?? NOBODY} />}
          <Tools c={c} busy={busy !== null} onChange={(tools) => void run(c.id, async () => put(await setConnectorTools({ data: { id: c.id, tools } })), "Couldn't save it")} />
        </Group>
      ))}

      {list && left.length > 0 && (
        <Group title={list.length ? 'Add a service' : 'Services'} note="A sign-in or a key stays on the computer Nocha runs on, and no job sees it.">
          {left.map((s) => (
            <div key={s.name}>
              <Row label={s.name} hint={s.about}>
                <Button
                  size="sm"
                  variant={pasting === s.name ? 'ghost' : 'outline'}
                  aria-label={pasting === s.name ? `Cancel ${s.name}` : `Connect ${s.name}`}
                  disabled={busy !== null}
                  onClick={() => (s.signIn ? void add(s.name, { name: s.name, url: s.url }) : setPasting(pasting === s.name ? null : s.name))}
                >
                  {busy === s.name && <Loader2 className="animate-spin" />}
                  {pasting === s.name ? 'Cancel' : 'Connect'}
                </Button>
              </Row>
              {pasting === s.name && <PasteKey s={s} busy={busy !== null} onAdd={(key) => void add(s.name, { name: s.name, url: s.url, key }, () => setPasting(null))} />}
            </div>
          ))}
        </Group>
      )}

      <Group title="Add another by its address" note="Any service with an MCP server: its docs say the address, often https://…/mcp. Without a key, Nocha opens the service’s page to sign in, if it has one that takes new apps.">
        <Body>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void add('add', form, () => setForm({ name: '', url: '', key: '' }))
            }}
            className="space-y-3"
          >
            <input className={field} aria-label="Name" placeholder="Name, e.g. Sentry" maxLength={40} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <input
              className={field}
              aria-label="Address of its MCP server"
              placeholder="Address of its MCP server (https://…)"
              value={form.url}
              onChange={(e) => setForm({ ...form, url: e.target.value })}
            />
            <input
              className={field}
              type="password"
              autoComplete="off"
              aria-label="Key or token (optional)"
              placeholder="Key or token, if you have one"
              value={form.key}
              onChange={(e) => setForm({ ...form, key: e.target.value })}
            />
            <Button type="submit" size="sm" className="gap-1.5" disabled={!form.name.trim() || !form.url.trim() || busy !== null}>
              {busy === 'add' && <Loader2 className="size-3.5 animate-spin" />}
              Connect
            </Button>
          </form>
        </Body>
      </Group>

      {uses && (
        <Group title="The web" note="Nocha’s own search and page reading, apart from any connector.">
          <Row before={<Globe className="size-4 text-muted-foreground" />} label="Web search" hint={uses.web.dms.length ? `In direct messages too: ${uses.web.dms.join(', ')}` : 'No agent has it in direct messages'} />
          <UsedBy what="the web" users={uses.web} />
        </Group>
      )}
    </>
  )
}

/** Where a service's key is made, step by step, and a box for it. */
function PasteKey({ s, busy, onAdd }: { s: Service; busy: boolean; onAdd: (key: string) => void }) {
  const [key, setKey] = useState('')
  if (!s.key) return null
  return (
    <Body className="pt-0">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          onAdd(key)
        }}
        className="space-y-3"
      >
        <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
          {s.key.steps.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ol>
        <Button asChild size="sm" variant="outline">
          <a href={s.key.page} target="_blank" rel="noreferrer">
            <ExternalLink /> Open {s.name}’s token page
          </a>
        </Button>
        <input className={field} type="password" autoComplete="off" aria-label={`${s.name} token`} placeholder="Paste the token" value={key} onChange={(e) => setKey(e.target.value)} />
        <Button type="submit" size="sm" disabled={!key.trim() || busy}>
          {busy && <Loader2 className="animate-spin" />}
          Add
        </Button>
      </form>
    </Body>
  )
}

/** The tools jobs may use, ticked. */
function Tools({ c, busy, onChange }: { c: Connector; busy: boolean; onChange: (tools: string[]) => void }) {
  return (
    <details className="p-3">
      <summary className="cursor-pointer">
        {c.tools.filter((t) => t.on).length} of {c.tools.length} tools ticked
      </summary>
      <p className="mt-2 text-xs text-muted-foreground">Jobs with this connector may use the ticked ones, without asking you. Those {c.name} says only read were ticked for you.</p>
      <ul className="mt-2 space-y-2">
        {c.tools.map((t) => (
          <li key={t.name}>
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                className="mt-1"
                checked={t.on}
                disabled={busy}
                onChange={(e) => onChange(c.tools.filter((x) => (x.name === t.name ? e.target.checked : x.on)).map((x) => x.name))}
              />
              <span className="min-w-0 flex-1">
                <span className="break-words">{t.name}</span>
                {!t.readOnly && <span className="text-xs text-warning-text"> · may change things</span>}
                <span className="line-clamp-2 text-xs text-muted-foreground">{t.description}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
    </details>
  )
}

/** The jobs that have it, each a link to its row on Agents; then the agents whose other jobs could be given it. */
function UsedBy({ what, users }: { what: string; users: Users }) {
  const router = useRouter()
  return (
    <div className="space-y-1.5 p-3">
      <div className="text-xs font-medium text-muted-foreground">Jobs that can use it</div>
      {users.jobs.length ? (
        <ul className="flex flex-wrap gap-1.5">
          {users.jobs.map((j) => (
            <li key={j.name}>
              <Link to="/agents" hash={`job-${j.name}`} title={`${j.agent}’s job`} className="inline-flex rounded-full border px-2 py-0.5 text-xs hover:bg-accent">
                {j.icon} {j.label}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm">
          None yet.{' '}
          <button type="button" className="text-primary underline" onClick={() => askNocha(router)}>
            Ask Nocha for one
          </button>
        </p>
      )}
      {users.agents.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Agents that may give their jobs {what}:{' '}
          {users.agents.map((a, i) => (
            <span key={a.id}>
              {i > 0 && ', '}
              <Link to="/agents" hash={`agent-${a.id}`} className="underline underline-offset-2 hover:text-foreground">
                {a.label}
              </Link>
            </span>
          ))}
        </p>
      )}
    </div>
  )
}

/** Which connectors a job, or an agent's jobs, may use; nothing when none is set up. One that's gone stays, to untick. */
export function ConnectorChoice({ chosen, onChange }: { chosen: string[]; onChange: (ids: string[]) => void }) {
  const [list, setList] = useState<Connector[]>([])
  useEffect(() => {
    getConnectors().then(setList, () => {})
  }, [])
  const rows = [...list.map((c) => ({ id: c.id, name: c.name })), ...chosen.filter((id) => !list.some((c) => c.id === id)).map((id) => ({ id, name: id }))]
  return rows.map((c) => (
    <label key={c.id} className="flex items-start gap-2">
      <input
        type="checkbox"
        className="mt-1"
        checked={chosen.includes(c.id)}
        onChange={(e) => onChange(e.target.checked ? [...chosen, c.id] : chosen.filter((x) => x !== c.id))}
      />
      <span>Use the connector {c.name}</span>
    </label>
  ))
}
