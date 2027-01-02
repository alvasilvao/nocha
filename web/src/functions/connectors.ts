// Server functions for Settings → Connectors (server/connectors.server.ts). A key goes in and never comes back out.
import { createServerFn } from '@tanstack/react-start'
import { getRequestHeader } from '@tanstack/react-start/server'
import { whoUses } from '#/server/agents.server'
import { addConnector, chooseTools, connectTo, listConnectors, refreshConnector, removeConnector, signInReturn, signInSaid } from '#/server/connectors.server'

export type { Connector } from '#/server/connectors.server'

const idOf = (v: unknown) => {
  const id = String(v ?? '')
  if (!/^[a-z0-9][a-z0-9-]{0,30}$/.test(id)) throw new Error('Not a connector')
  return id
}

export const getConnectors = createServerFn({ method: 'GET' }).handler(() => listConnectors())

export const addNewConnector = createServerFn({ method: 'POST' })
  .validator((d: { name: string; url: string; key: string }) => ({
    name: String(d.name ?? '').slice(0, 100),
    url: String(d.url ?? '').slice(0, 2000),
    key: String(d.key ?? '').slice(0, 600),
  }))
  .handler(({ data }) => addConnector(data.name, data.url, data.key))

/** Adds one without a key, or gives the service's page to sign in on, which comes back to `origin`. */
export const connectService = createServerFn({ method: 'POST' })
  .validator((d: { origin: string; id?: string; name?: string; url?: string }) => ({
    origin: String(d.origin),
    to: d.id ? { id: idOf(d.id) } : { name: String(d.name ?? '').slice(0, 100), url: String(d.url ?? '').slice(0, 2000) },
  }))
  .handler(({ data }) => connectTo(data.to, signInReturn(data.origin, getRequestHeader('host') ?? null)))

/** How the sign-in I'm back from went; null when there was none. */
export const getSignInSaid = createServerFn({ method: 'POST' }).handler(() => signInSaid())

/** Which jobs and agents can use the web, and each connector. */
export const getWhoUses = createServerFn({ method: 'GET' }).handler(() => whoUses())

export const readConnectorAgain = createServerFn({ method: 'POST' })
  .validator(idOf)
  .handler(({ data }) => refreshConnector(data))

export const setConnectorTools = createServerFn({ method: 'POST' })
  .validator((d: { id: string; tools: string[] }) => ({ id: idOf(d.id), tools: (Array.isArray(d.tools) ? d.tools : []).slice(0, 200).map((t) => String(t).slice(0, 128)) }))
  .handler(({ data }) => chooseTools(data.id, data.tools))

export const forgetConnector = createServerFn({ method: 'POST' })
  .validator(idOf)
  .handler(({ data }) => removeConnector(data))
