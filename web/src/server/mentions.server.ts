// @agent in a thread (lib/mentions.ts): any agent can be asked in any thread. It answers that reply
// only, from a new conversation given the post and the thread so far; it has its own
// limits, as in its DM (bin/bot-reply, docs/what-a-job-can-do.md). A reply
// naming no one goes to who answers there anyway: the conversation that made the post, else defaultAgent,
// asked the same way as with @. Which agent is asked is kept in my reply's
// meta.mention, and its answer has meta.mention too. Server only.
import { stmt } from './db.server'
import { replyCommand } from './paths.server'
import { isQuestion, metaOf } from './threads.server'
import type { threadRows } from './threads.server'
import { DEFAULT_AGENT, DM_PREFIX, agentNameOf, agentOfDm, dmChannelOf } from '#/lib/dm'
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

/** Whether replies in this thread go to that agent anyway: its DM, a post or reply of one of its jobs, or by default. */
function answersHere(t: Thread, a: Mentionable) {
  if (!t.botAnswers) return defaultAgent(t)?.id === a.id
  if (isQuestion(t.post)) return agentOfDm(t.post.channel_id) === a.id
  if (t.post.author !== 'me') return agentNameOf(t.post.author_name) === a.id
  const reply = [...t.replies].reverse().find((r) => r.author !== 'me' && typeof metaOf(r.meta).job === 'string')
  return !!reply && agentNameOf(reply.author_name) === a.id
}

const allAgents = () =>
  (
    stmt(`SELECT id, COALESCE(bot_label, label) AS label, COALESCE(bot_icon, icon) AS icon FROM channels
          WHERE id LIKE '${DM_PREFIX}%' ORDER BY label COLLATE NOCASE`).all() as Mentionable[]
  ).flatMap((c) => {
    const id = agentOfDm(c.id)
    return id ? [{ ...c, id, label: id }] : []
  })

/**
 * Who answers a reply naming no one on a post without a conversation of its own (a day of the Journal, an
 * alert): the DM's agent, else the one the post is by, else Nocha. null: the thread's own conversation
 * answers (botAnswers), or nothing does (no reply command).
 */
export function defaultAgent(t: Thread): Mentionable | null {
  if (!replyCommand() || !t.canReply || t.botAnswers) return null
  const all = allAgents()
  const dm = agentOfDm(t.post.channel_id)
  return (
    all.find((a) => a.id === dm) ??
    (t.post.author === 'me' ? undefined : all.find((a) => a.id === agentNameOf(t.post.author_name))) ??
    all.find((a) => a.id === DEFAULT_AGENT.id) ??
    null
  )
}

/** The name of who answers a reply naming no one, or null: nobody. */
export function whoAnswers(t: Thread): string | null {
  if (!t.botAnswers) return defaultAgent(t)?.label ?? null
  if (isQuestion(t.post)) return agentLabel(agentOfDm(t.post.channel_id) ?? DEFAULT_AGENT.id)
  if (t.post.author !== 'me') return t.post.author_name
  return [...t.replies].reverse().find((r) => r.author !== 'me' && typeof metaOf(r.meta).job === 'string')?.author_name ?? null
}

/** The agents @ can ask in this thread: all but the one answering there anyway. None without a reply command. */
export const mentionable = (t: Thread): Mentionable[] =>
  replyCommand() && t.canReply ? allAgents().filter((a) => !answersHere(t, a)) : []

/** The agent my reply asks with @, or null. Throws for more than one: a reply gets one answer. */
export function mentionIn(t: Thread, text: string): string | null {
  const ids = mentionedAgents(text, mentionable(t))
  if (ids.length > 1) throw new Error('Mention one agent at a time')
  return ids[0] ?? null
}
