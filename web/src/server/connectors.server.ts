// Settings → Connectors: the MCP servers jobs may use. bin/connector (lib/connectors.py) asks them and keeps what
// they have in connectors.json; the key is kept here, with Nocha's keys (KEYS), and never goes back to the browser. Server only.
import { runBin } from '#/server/bin.server'
import { checkKey, setEnv } from '#/server/voice-key.server'

export type ConnectorTool = { name: string; description: string; readOnly: boolean; on: boolean }
export type Connector = { id: string; name: string; url: string; hasKey: boolean; tools: ConnectorTool[] }
type Told = Connector & { keyName: string }

const TIMEOUT = 150_000 // a slow server, asked a few times
const ask = async <T>(args: string[], input?: unknown) => JSON.parse(await runBin('connector', args, TIMEOUT, input === undefined ? undefined : JSON.stringify(input))) as T
const shown = ({ id, name, url, hasKey, tools }: Told): Connector => ({ id, name, url, hasKey, tools })

export const listConnectors = async () => (await ask<Told[]>(['list'])).map(shown)

/** Kept only if the server answers. */
export async function addConnector(name: string, url: string, typed: string): Promise<Connector> {
  const key = checkKey(typed.trim())
  const made = await ask<Told>(['add'], { name, url, key })
  try {
    setEnv({ [made.keyName]: key })
  } catch (e) {
    await ask(['remove', made.id])
    throw e
  }
  return { ...shown(made), hasKey: !!key }
}

export const refreshConnector = async (id: string) => shown(await ask<Told>(['refresh', id]))

/** The tools jobs may use, and no others. */
export const chooseTools = async (id: string, tools: string[]) => shown(await ask<Told>(['choose', id], tools))

export async function removeConnector(id: string) {
  const { keyName } = await ask<{ keyName: string }>(['remove', id])
  setEnv({ [keyName]: '' })
}
