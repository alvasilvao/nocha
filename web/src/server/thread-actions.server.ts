// What I do in a thread: reply, ask again, mark it read (functions/threads.ts). Apart from
// threads.server.ts, which posting a message needs itself. Server only.
import { didLook } from './look-around.server'
import { notify } from './bus.server'
import { stmt } from './db.server'
import { clearDraft } from './drafts.server'
import { postMessage } from './messages.server'
import { replyRunning } from './answer-runs.server'
import { startReply } from './answers.server'
import { defaultAgent, mentionIn } from './mentions.server'
import { metaOf, latestReplyId, markThreadRead, markThreadUnread, planAction, planWaiting, threadRows } from './threads.server'
import { currentMessageId } from './todos.server'
import { DM_CHANNEL } from '#/lib/dm'
import { projectProposal } from './project-proposal.server'
import { acceptScript } from './script-plan.server'
import { errorText } from '#/lib/errors'

/** A reply that says yes to a plan, and nothing else (or what its button says). */
const YES = /^(?:yes|yes,? please|ok|okay|s[ií]|go ahead|looks good|yes,? create (?:it|the (?:project|job)))[.!]?$/i

/**
 * Posts my reply in a post's thread, removes its draft and starts its answer: the agent's it names with
 * @, else the bot's on a post from a Claude run, else the default agent's (mentions.server.ts). `pasted`: how many of its words were (Activity).
 * `plan`: the plan whose button I chose, which says what my reply does; a reply I'm typing stays.
 */
export async function sendReply(postId: number, text: string, pasted = 0, plan?: number) {
  // The post may have a newer version since the page showed it, which has the thread now.
  const t = threadRows(currentMessageId(postId))
  if (!t) throw new Error('That post is gone')
  if (!t.canReply) throw new Error('This post doesn’t take replies')
  const waiting = planWaiting(t)
  if (plan !== undefined && waiting?.id !== plan) throw new Error('This plan isn’t the latest message any more. Ask for a new one.')
  const action = waiting && planAction(waiting)
  if (plan !== undefined && action) text = action
  const says = text.trim().replace(/[.!]$/, '').toLowerCase()
  const yes = waiting && (plan !== undefined || YES.test(text.trim()) || says === action?.toLowerCase())
  const mention = mentionIn(t, text) ?? defaultAgent(t)?.id
  const id = postMessage({
    channel: t.post.channel_id,
    body: text,
    author: 'me',
    threadId: t.post.id,
    ...(mention || pasted ? { meta: { ...(mention ? { mention } : {}), ...(pasted ? { pasted } : {}) } } : {}),
  })
  didLook('reply')
  if (plan === undefined) clearDraft(t.post.id)
  markThreadRead(t.post.id, id)
  // Consume only the immediately preceding plan. Posting the user's reply above prevents replay.
  if (waiting && !mention && yes && action !== 'Create project') {
    let body
    try {
      // It makes what the message shows, or nothing (lib/gather_plan.py), then tries the script: up to a minute.
      body = await acceptScript(metaOf(waiting.meta).scriptPlan, waiting.body, `a Nocha thread, #${t.post.id}`)
    } catch (e) {
      body = 'Nothing was set up. ' + errorText(e)
    }
    // By whoever proposed it. projectResult: it's told with my next message.
    postMessage({ channel: t.post.channel_id, threadId: t.post.id, body, author: waiting.author, authorName: waiting.author_name,
      ...(waiting.author_icon ? { authorIcon: waiting.author_icon } : {}), meta: { replyTo: id, projectResult: true } })
    return { id, error: null }
  }
  if (waiting && !mention && yes) {
    let body
    try {
      const proposed = projectProposal(metaOf(waiting.meta).projectProposal)
      if (!waiting.body.endsWith(proposed.review)) throw new Error('Please ask for a fresh proposal.')
      const { acceptProject } = await import('./projects.server')
      body = await acceptProject(proposed)
    } catch (e) {
      body = 'Project setup stopped. ' + errorText(e)
    }
    postMessage({ channel: DM_CHANNEL, threadId: t.post.id, body, meta: { replyTo: id, projectResult: true } })
    return { id, error: null }
  }
  if (!t.botAnswers && !mention) return { id, error: null as string | null }
  try {
    await startReply(id)
    return { id, error: null as string | null }
  } catch (e) {
    return { id, error: errorText(e) }
  }
}

/**
 * One thread read (up to `before`: late.server.ts), or unread again: its latest answer, or everything
 * from the reply `from` on.
 */
export function setThreadState(post: number, read: boolean, from?: number, before?: number) {
  // Sent late, the post may have a newer version, which has the thread now.
  const postId = currentMessageId(post)
  const channelId = stmt('SELECT channel_id FROM messages WHERE id = ? AND thread_id IS NULL', true).get(postId) as string | undefined
  if (!channelId) throw new Error('That post is gone')
  if (read) markThreadRead(postId, before === undefined ? undefined : latestReplyId(postId, before))
  else markThreadUnread(postId, from)
  notify(channelId)
}

/** Asks again: my reply gets a new answer. A "✗ Couldn't answer" to it is hidden first. */
export async function askAgain(replyId: number) {
  if (replyRunning(replyId)) return
  stmt(`UPDATE messages SET hidden_at = ? WHERE json_extract(meta, '$.failedReply') = ? AND hidden_at IS NULL`).run(
    Date.now(),
    replyId,
  )
  await startReply(replyId)
}
