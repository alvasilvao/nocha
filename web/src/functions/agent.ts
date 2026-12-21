// Server functions for direct messages with agents (lib/dm.ts): ask a question in one. Logic in
// server/agent.server.ts.
import { createServerFn } from '@tanstack/react-start'
import { MAX_QUESTION, askClaude } from '#/server/agent.server'
import { DM_CHANNEL, agentOfDm } from '#/lib/dm'

/** Asks an agent: my question as a post in our DM (the default agent's, or `channel`'s), answered in its thread. */
export const ask = createServerFn({ method: 'POST' })
  .validator((d: string | { text: string; channel?: string }) => {
    const { text, channel } = typeof d === 'string' ? { text: d, channel: undefined } : d
    const t = String(text ?? '').trim()
    if (!t) throw new Error('Nothing to ask')
    if (t.length > MAX_QUESTION) throw new Error('Too long')
    const c = channel === undefined ? DM_CHANNEL : String(channel)
    if (agentOfDm(c) === null) throw new Error('Not a direct message')
    return { text: t, channel: c }
  })
  .handler(async ({ data }) => askClaude(data.text, data.channel))
