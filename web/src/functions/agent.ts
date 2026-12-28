// Server functions for direct messages with agents (lib/dm.ts): ask a question in one. Logic in
// server/agent.server.ts.
import { createServerFn } from '@tanstack/react-start'
import { MAX_QUESTION, askClaude } from '#/server/agent.server'
import { checkPasted } from '#/server/written.server'
import { keyFrom, once } from '#/server/once.server'
import { linkable } from '#/lib/ask-note'
import { DM_CHANNEL, agentOfDm } from '#/lib/dm'

/** Asks an agent: my question as a post in our DM (the default agent's, or `channel`'s), answered in its thread. `about`: the id of the note it's about. */
export const ask = createServerFn({ method: 'POST' })
  .validator((d: string | { text: string; channel?: string; key?: string; about?: string; pasted?: number }) => {
    const { text, channel, key, about } = typeof d === 'string' ? { text: d, channel: undefined, key: undefined, about: undefined } : d
    const pasted = typeof d === 'string' ? 0 : checkPasted(d.pasted)
    const t = String(text ?? '').trim()
    if (!t) throw new Error('Nothing to ask')
    if (t.length > MAX_QUESTION) throw new Error('Too long')
    const c = channel === undefined ? DM_CHANNEL : String(channel)
    if (agentOfDm(c) === null) throw new Error('Not a direct message')
    if (about !== undefined && !linkable(String(about))) throw new Error('This note’s name can’t be linked: rename it without [ ] | #')
    return { text: t, channel: c, key: keyFrom(key), pasted, about: about === undefined ? undefined : String(about) }
  })
  .handler(async ({ data }) => once(data.key, () => askClaude(data.text, data.channel, data.about, data.pasted)))
