// New versions of Nocha (server/update.server.ts): Settings → Updates. Bodies run on the server only.
import { createServerFn } from '@tanstack/react-start'
import { requestCheck, requestUpdate, updateState } from '#/server/update.server'

export type { UpdateState } from '#/server/update.server'

export const getUpdate = createServerFn({ method: 'GET' }).handler(() => updateState())

export const checkForUpdate = createServerFn({ method: 'POST' }).handler(() => {
  requestCheck()
  return { ok: true }
})

export const startUpdate = createServerFn({ method: 'POST' }).handler(() => {
  requestUpdate()
  return { ok: true }
})
