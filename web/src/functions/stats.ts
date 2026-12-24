// What this Nocha holds and the space it takes (Settings → Stats).
import { createServerFn } from '@tanstack/react-start'
import { stats } from '#/server/stats.server'

export type { Stats } from '#/server/stats.server'

export const getStats = createServerFn({ method: 'GET' }).handler(async () => stats())
