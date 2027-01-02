// Settings → Connectors: services a job can use, by their MCP server's address, and which of their tools.
import { Loader2, RefreshCw, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { askConfirm } from '#/components/Ask'
import { Body, Group, Row } from '#/components/settings/parts'
import { Button } from '#/components/ui/button'
import { addNewConnector, forgetConnector, getConnectors, readConnectorAgain, setConnectorTools } from '#/functions/connectors'
import type { Connector } from '#/functions/connectors'
import { backgroundFailed, failed } from '#/lib/notice'

const hostOf = (url: string) => (URL.canParse(url) ? new URL(url).host : url)

export function ConnectorSettings() {
  const [list, setList] = useState<Connector[] | null>(null)
  const [form, setForm] = useState({ name: '', url: '', key: '' })
  const [busy, setBusy] = useState<string | null>(null)
  useEffect(() => {
    getConnectors().then(setList, (e: unknown) => backgroundFailed(e, "Couldn't read your connectors"))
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
  const changed = (c: Connector) => setList((l) => (l ?? []).map((x) => (x.id === c.id ? c : x)))
  const add = (e: React.FormEvent) => {
    e.preventDefault()
    void run(
      'add',
      async () => {
        const c = await addNewConnector({ data: form })
        setList((l) => [...(l ?? []), c])
        setForm({ name: '', url: '', key: '' })
      },
      "Couldn't add it",
    )
  }
  const remove = async (c: Connector) => {
    const ok = await askConfirm({
      title: `Remove ${c.name}?`,
      body: 'Nocha forgets its key. Jobs that use it stop, and say why in ~alerts, until you add it again under the same name.',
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
  const field = 'field h-9 w-full px-3 text-sm'
  return (
    <>
      {list?.map((c) => (
        <Group key={c.id} title={c.name} note="Ticked: the tools jobs with this connector may use. Those the service says only read were ticked for you.">
          <Row label={hostOf(c.url)} hint={`${c.hasKey ? 'With a key' : 'No key'} · in a job’s rules: ${c.id}`}>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Read ${c.name}’s tools again`}
              title="Read its tools again"
              disabled={busy === c.id}
              onClick={() => void run(c.id, async () => changed(await readConnectorAgain({ data: c.id })), "Couldn't read its tools")}
            >
              <RefreshCw className={busy === c.id ? 'animate-spin' : ''} />
            </Button>
            <Button variant="ghost" size="icon-sm" aria-label={`Remove ${c.name}`} title="Remove" disabled={busy === c.id} onClick={() => void remove(c)}>
              <Trash2 />
            </Button>
          </Row>
          <details className="p-3">
            <summary className="cursor-pointer">
              {c.tools.filter((t) => t.on).length} of {c.tools.length} tools ticked
            </summary>
            <ul className="mt-2 space-y-2">
              {c.tools.map((t) => (
                <li key={t.name}>
                  <label className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={t.on}
                      disabled={busy === c.id}
                      onChange={(e) => {
                        const tools = c.tools.filter((x) => (x.name === t.name ? e.target.checked : x.on)).map((x) => x.name)
                        void run(c.id, async () => changed(await setConnectorTools({ data: { id: c.id, tools } })), "Couldn't save it")
                      }}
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
        </Group>
      ))}

      <Group
        title={list?.length ? 'Add another' : 'Add a connector'}
        note="The key stays on the computer Nocha runs on, and no job sees it. Services that only offer a sign-in page don’t work yet."
      >
        <Body>
          <form onSubmit={add} className="space-y-3">
            <p className="text-sm text-muted-foreground">
              GitHub, for example: the address https://api.githubcopilot.com/mcp/readonly, and a personal access token as its key, with only the access your jobs
              need.
            </p>
            <input className={field} aria-label="Name" placeholder="Name, e.g. GitHub" maxLength={40} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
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
              placeholder="Key or token, if it needs one"
              value={form.key}
              onChange={(e) => setForm({ ...form, key: e.target.value })}
            />
            <Button type="submit" size="sm" className="gap-1.5" disabled={!form.name.trim() || !form.url.trim() || busy === 'add'}>
              {busy === 'add' && <Loader2 className="size-3.5 animate-spin" />}
              Add
            </Button>
          </form>
        </Body>
      </Group>
    </>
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
