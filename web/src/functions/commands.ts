// Server functions for slash commands (components/slash.ts). Bodies run on the server only.
import { createServerFn } from '@tanstack/react-start'
import { jobNames, runJob } from '#/server/commands.server'
import { didLook } from '#/server/look-around.server'
import { captureToToday } from '#/server/voice.server'

/** /run <job>: start it now. */
export const runJobNow = createServerFn({ method: 'POST' })
  .validator((name: string) => String(name ?? '').slice(0, 100))
  .handler(async ({ data }) => runJob(data))

/** /run's menu: the jobs there are. */
export const getJobNames = createServerFn({ method: 'GET' }).handler(async () => jobNames())

/** /note <text>: a line in today's Log, as a spoken capture is (Undo: undoCapture). */
export const addToToday = createServerFn({ method: 'POST' })
  .validator((text: string) => String(text ?? '').trim().slice(0, 10_000))
  .handler(async ({ data }) => {
    if (!data) throw new Error('Nothing to add')
    didLook('write')
    return captureToToday(data)
  })
