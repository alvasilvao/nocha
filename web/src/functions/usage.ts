// What the AI calls used, per agent and per job (Settings → Stats).
import { createServerFn } from '@tanstack/react-start'
import { PERIODS, runHistory } from '#/lib/usage'
import type { Period, RunQuery } from '#/lib/usage'
import { usage, usageLines } from '#/server/usage.server'

export const getUsage = createServerFn({ method: 'GET' })
  .validator((p: Period): Period => (Object.hasOwn(PERIODS, p) ? p : '7'))
  .handler(async ({ data }) => usage(data))

export const getRunHistory = createServerFn({ method: 'GET' })
  .validator((q: RunQuery) => {
    if (typeof q?.job !== 'string' || (q.agent !== undefined && typeof q.agent !== 'string') || (q.from !== undefined && !Number.isFinite(q.from)))
      throw new Error('Invalid run history request')
    return q
  })
  .handler(async ({ data }) => runHistory(await usageLines(), data))
