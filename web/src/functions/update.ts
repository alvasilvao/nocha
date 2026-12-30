// New versions of Nocha (server/update.server.ts): Settings → About. Bodies run on the server only.
import { getRequest } from '@tanstack/react-start/server'
import { canManage, requireAdmin } from '#/server/management.server'
import { createServerFn } from '@tanstack/react-start'
import { checkNow, requestUpdate, setChecksItself, updateState } from '#/server/update.server'

export type { UpdateState } from '#/server/update.server'

export const getUpdate = createServerFn({ method: 'GET' }).handler(() => ({ ...updateState(), manage: canManage(getRequest()) }))

export const checkForUpdate = createServerFn({ method: 'POST' }).handler(async () => {
  requireAdmin(getRequest())
  await checkNow()
  return updateState()
})

/** Update to the newest release: the updater does it (bin/nocha-updater). */
export const startUpdate = createServerFn({ method: 'POST' }).handler(() => {
  requireAdmin(getRequest())
  requestUpdate()
  return updateState()
})

/** Whether Nocha looks by itself. */
export const setUpdateCheck = createServerFn({ method: 'POST' })
  .validator((on: boolean) => on === true)
  .handler(({ data }) => {
    requireAdmin(getRequest())
    setChecksItself(data)
    return updateState()
  })
