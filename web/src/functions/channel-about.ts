// Server function for a channel's About panel (server/channel-about.server.ts). Bodies run on the server only.
import { createServerFn } from '@tanstack/react-start'
import { channelAbout, channelWorkers } from '#/server/channel-about.server'

export type { ChannelAbout, ChannelJob, ChannelWorkers, RuleSummary } from '#/server/channel-about.server'

/** Who posts in a channel, when they run next, and what Claude may do there. */
export const getChannelAbout = createServerFn({ method: 'GET' })
  .validator((channelId: string) => String(channelId))
  .handler(async ({ data }) => ({ about: await channelAbout(data), now: Date.now() }))

/** Every channel's jobs and their agents, by channel id (a channel's menu). */
export const getChannelWorkers = createServerFn({ method: 'GET' }).handler(() => channelWorkers())
