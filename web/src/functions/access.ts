// Reaching Nocha from the phone (server/access.server.ts): Settings → Phone & devices. Bodies run on
// the server only.
import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { accessState, connect, forgetDevice, forgetPasskey, pairLink, retryServing, setFunnel } from '#/server/access.server'
import { requestTailscale } from '#/server/update.server'

export type { Access } from '#/server/access.server'

export const getAccess = createServerFn({ method: 'GET' }).handler(() => accessState(getRequest()))

export const connectTailscale = createServerFn({ method: 'POST' }).handler(() => {
  connect()
  return { ok: true }
})

export const startTailscale = createServerFn({ method: 'POST' }).handler(() => {
  requestTailscale()
  return { ok: true }
})

export const changeFunnel = createServerFn({ method: 'POST' })
  .validator((on: boolean) => on === true)
  .handler(({ data }) => {
    setFunnel(data)
    return { ok: true }
  })

export const retryTailscale = createServerFn({ method: 'POST' }).handler(() => {
  retryServing()
  return { ok: true }
})

export const newPairLink = createServerFn({ method: 'POST' }).handler(() => pairLink())

export const removeDevice = createServerFn({ method: 'POST' })
  .validator((id: string) => String(id))
  .handler(({ data }) => ({ removed: forgetDevice(data) }))

export const removePasskeyOf = createServerFn({ method: 'POST' })
  .validator((id: string) => String(id))
  .handler(({ data }) => ({ removed: forgetPasskey(data) }))
