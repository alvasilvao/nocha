// New versions of Nocha (server/update.server.ts): Settings → Updates. Bodies run on the server only.
import { createServerFn } from '@tanstack/react-start'
import { checkNow, setChecksItself, updateState } from '#/server/update.server'

export type { UpdateState } from '#/server/update.server'

export const getUpdate = createServerFn({ method: 'GET' }).handler(() => updateState())

export const checkForUpdate = createServerFn({ method: 'POST' }).handler(async () => {
  await checkNow()
  return updateState()
})

/** Whether Nocha looks by itself. */
export const setUpdateCheck = createServerFn({ method: 'POST' })
  .validator((on: boolean) => on === true)
  .handler(({ data }) => {
    setChecksItself(data)
    return updateState()
  })
