import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { ROOT } from './paths.server'

export const statusDir = path.join(ROOT, 'state', 'update')
// Local development has no Docker volume. In Compose only the app and manager share this inbox.
export const requestDir = () => process.env.NOCHA_REQUESTS || statusDir

export function sendRequest(file: 'update' | 'tailscale' | 'browse' | 'notes', body: string) {
  const target = path.join(requestDir(), file)
  const tmp = target + '.' + randomUUID()
  fs.writeFileSync(tmp, body, { mode: 0o600, flag: 'wx' })
  fs.renameSync(tmp, target)
}
