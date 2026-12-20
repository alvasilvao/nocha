// Server functions for Claude in Nocha: ask a question in #claude. Logic in
// server/agent.server.ts.
import { createServerFn } from '@tanstack/react-start'
import { MAX_QUESTION, askClaude } from '#/server/agent.server'

/** Asks Claude: my question as a post in #claude, answered in its thread. */
export const ask = createServerFn({ method: 'POST' })
  .validator((text: string) => {
    const t = String(text ?? '').trim()
    if (!t) throw new Error('Nothing to ask')
    if (t.length > MAX_QUESTION) throw new Error('Too long')
    return t
  })
  .handler(async ({ data }) => askClaude(data))
