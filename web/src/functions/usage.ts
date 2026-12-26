// What the AI calls used, per agent and per job (Settings → Stats).
import { createServerFn } from '@tanstack/react-start'
import { PERIODS } from '#/lib/usage'
import type { Period } from '#/lib/usage'
import { usage } from '#/server/usage.server'

export const getUsage = createServerFn({ method: 'GET' })
  .validator((p: Period): Period => (Object.hasOwn(PERIODS, p) ? p : '7'))
  .handler(async ({ data }) => usage(data))
