// Reaching Nocha from the phone (server/access.server.ts): Settings → Phone & devices. Bodies run on
// the server only.
import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { canManage, grantAdmin, requireAdmin } from '#/server/management.server'
import { accessState, connect, forgetDevice, forgetPasskey, pairLink, retryServing, setFunnel } from '#/server/access.server'
import { requestTailscale } from '#/server/update.server'

export type { Access } from '#/server/access.server'

export const getAccess = createServerFn({ method: 'GET' }).handler(() => {
  const request = getRequest()
  return canManage(request) ? accessState(request) : null
})

export const setAdmin = createServerFn({ method: 'POST' })
  .validator((d: { id: string; enabled: boolean }) => ({ id: String(d.id), enabled: d.enabled === true }))
  .handler(({ data }) => grantAdmin(getRequest(), data.id, data.enabled))

export const connectTailscale = createServerFn({ method: 'POST' }).handler(() => {
  requireAdmin(getRequest())
  connect()
  return { ok: true }
})

export const startTailscale = createServerFn({ method: 'POST' }).handler(() => {
  requireAdmin(getRequest())
  requestTailscale()
  return { ok: true }
})

export const changeFunnel = createServerFn({ method: 'POST' })
  .validator((on: boolean) => on === true)
  .handler(({ data }) => {
    requireAdmin(getRequest())
    setFunnel(data)
    return { ok: true }
  })

export const retryTailscale = createServerFn({ method: 'POST' }).handler(() => {
  requireAdmin(getRequest())
  retryServing()
  return { ok: true }
})

export const newPairLink = createServerFn({ method: 'POST' }).handler(() => {
  requireAdmin(getRequest())
  return pairLink()
})

export const removeDevice = createServerFn({ method: 'POST' })
  .validator((id: string) => String(id))
  .handler(({ data }) => {
    requireAdmin(getRequest())
    return { removed: forgetDevice(data) }
  })

export const removePasskeyOf = createServerFn({ method: 'POST' })
  .validator((id: string) => String(id))
  .handler(({ data }) => {
    requireAdmin(getRequest())
    return { removed: forgetPasskey(data) }
  })
