// The same local trust boundary as src/start.ts. Only the host grants remote rights.
// A synced passkey carries its grant to all sessions using it.
import { listPasskeys, sessionOf } from './auth.server'
import { isThisComputer } from './request-checks.server'
import { store, stored } from './settings.server'

export const adminPasskey = (id: string) => stored('management:' + id) === 'yes'

export function canManage(request: Request) {
  if (isThisComputer(request)) return true
  const session = sessionOf(request.headers.get('cookie'))
  return !!session && adminPasskey(session.passkeyId)
}

export function requireAdmin(request: Request) {
  if (!canManage(request)) throw new Error('Admin access required. Enable this passkey on the host in Settings → Phone & devices.')
}

export function grantAdmin(request: Request, id: string, enabled: boolean) {
  if (!isThisComputer(request)) throw new Error('Only the host computer can change admin access.')
  if (!listPasskeys().some((key) => key.id === id)) throw new Error('Unknown passkey')
  store('management:' + id, enabled ? 'yes' : 'no')
  return { ok: true }
}
