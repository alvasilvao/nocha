// Server functions for Settings → Connectors (server/connectors.server.ts). A key goes in and never comes back out.
import { createServerFn } from '@tanstack/react-start'
import { addConnector, chooseTools, listConnectors, refreshConnector, removeConnector } from '#/server/connectors.server'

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

export const readConnectorAgain = createServerFn({ method: 'POST' })
  .validator(idOf)
  .handler(({ data }) => refreshConnector(data))

export const setConnectorTools = createServerFn({ method: 'POST' })
  .validator((d: { id: string; tools: string[] }) => ({ id: idOf(d.id), tools: (Array.isArray(d.tools) ? d.tools : []).slice(0, 200).map((t) => String(t).slice(0, 128)) }))
  .handler(({ data }) => chooseTools(data.id, data.tools))

export const forgetConnector = createServerFn({ method: 'POST' })
  .validator(idOf)
  .handler(({ data }) => removeConnector(data))
