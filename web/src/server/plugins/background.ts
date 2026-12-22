// Background work that must run whether or not a page is open: due reminders (their pushes),
// queued posts in state/outbox/ and trimming old note history. Started once when the server starts (a Nitro plugin, vite.config.ts),
// so a restart or deploy never leaves them waiting for the first page load. The timers are kept on
// globalThis, so a dev server's reload never starts a second one.
import { definePlugin } from 'nitro'
import { drainOutbox, startOutboxDrain } from '#/server/messages.server'
import { fireDue, startReminders } from '#/server/reminders.server'
import { backfillTitles } from '#/server/link-titles.server'
import { ensureAgentChannel, moveOldDmFolder } from '#/server/agent.server'
import { replyCommand } from '#/server/paths.server'
import { pruneChanges } from '#/server/note-changes.server'
import { syncAgentAuthors } from '#/server/agents.server'

const g = globalThis as { __nochaPruneTimer?: ReturnType<typeof setInterval>; __nochaAgentsTimer?: ReturnType<typeof setInterval> }

function prune() {
  try {
    pruneChanges()
  } catch (e) {
    console.error('Pruning note changes:', e)
  }
}

export default definePlugin(() => {
  // Before anything posts or syncs: the default agent's DM out of Claude/, its folder from before.
  try {
    moveOldDmFolder()
  } catch (e) {
    console.error('Couldn’t move Claude/ to the DMs:', e)
  }
  startReminders()
  startOutboxDrain()
  // Anything that came due or was queued while Nocha was down.
  drainOutbox(true)
  void fireDue()
  // Read later links whose page title was never looked up (saved before that existed, or mid-fetch at a stop).
  void backfillTitles().catch((e) => console.error('Read later titles:', e))
  // The DM with the default agent is there before the first question: its ask box is in it (agent.server.ts). Only with
  // something to answer it (nocha.toml's `reply`). Its folder in the vault comes with the first question.
  try {
    if (replyCommand()) ensureAgentChannel({ folder: false })
  } catch (e) {
    console.error('Couldn’t make the DM with the default agent:', e)
  }
  // Every job's posts and answers shown as its agent (agents.server.ts): an agent changed by hand, or
  // a job moved, while Nocha was down. Only with jobs to run (nocha.toml's `reply`).
  // Then every 5 min, for a change made with bin/agent from the shell.
  if (replyCommand()) {
    const sync = () => void syncAgentAuthors().catch((e) => console.error('Agents as authors:', e))
    sync()
    g.__nochaAgentsTimer ??= setInterval(sync, 5 * 60_000).unref()
  }
  // Note history older than a year (note-changes.server.ts): now, then once a day.
  prune()
  g.__nochaPruneTimer ??= setInterval(prune, 86_400_000).unref()
})
