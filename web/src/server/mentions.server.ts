// @agent in a thread (lib/mentions.ts): any agent can be asked in any thread. It answers that reply
// only, from a new conversation given the post and the thread so far; it reads my notes and changes
// nothing, with no web, whatever its limits say (bin/bot-reply, docs/what-a-job-can-do.md). A reply
// naming no one goes to who answers there anyway. Which agent is asked is kept in my reply's
// meta.mention, and its answer has meta.mention too. Server only.
import { stmt } from './db.server'
import { replyCommand } from './paths.server'
import { isQuestion, metaOf } from './threads.server'
import type { threadRows } from './threads.server'
import { DM_PREFIX, agentOfDm, dmChannelOf } from '#/lib/dm'
import { mentionedAgents } from '#/lib/mentions'
import type { Mentionable } from '#/lib/mentions'

type Thread = NonNullable<ReturnType<typeof threadRows>>

/** The agent a message's meta names (my reply: who it asks; an answer: who it's from), or null. */
export function mentionOf(meta: string | null): string | null {
  const id = metaOf(meta).mention
  return typeof id === 'string' && agentOfDm(dmChannelOf(id)) === id ? id : null
}

/** An agent's name as shown, by its DM channel (agents.server.ts keeps it); its id without one. */
export const agentLabel = (id: string) =>
  (stmt('SELECT COALESCE(bot_label, label) FROM channels WHERE id = ?', true).get(dmChannelOf(id)) as string | undefined) || id

/** Whether replies in this thread go to that agent anyway: its DM, or a post or reply of one of its jobs. */
function answersHere(t: Thread, a: Mentionable) {
  if (!t.botAnswers) return false
  if (isQuestion(t.post)) return agentOfDm(t.post.channel_id) === a.id
  if (t.post.author !== 'me') return t.post.author_name === a.label
  return [...t.replies].reverse().find((r) => r.author !== 'me' && typeof metaOf(r.meta).job === 'string')?.author_name === a.label
}

const allAgents = () =>
  (
    stmt(`SELECT id, COALESCE(bot_label, label) AS label, COALESCE(bot_icon, icon) AS icon FROM channels
          WHERE id LIKE '${DM_PREFIX}%' ORDER BY label COLLATE NOCASE`).all() as Mentionable[]
  ).flatMap((c) => {
    const id = agentOfDm(c.id)
    return id ? [{ ...c, id }] : []
  })

/** The agents @ can ask in this thread: all but the one answering there anyway. None without a reply command. */
export const mentionable = (t: Thread): Mentionable[] =>
  replyCommand() && t.canReply ? allAgents().filter((a) => !answersHere(t, a)) : []

/** The agent my reply asks with @, or null. Throws for more than one: a reply gets one answer. */
export function mentionIn(t: Thread, text: string): string | null {
  const ids = mentionedAgents(text, mentionable(t))
  if (ids.length > 1) throw new Error('Mention one agent at a time')
  return ids[0] ?? null
}
