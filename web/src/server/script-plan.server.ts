// My yes to a job's script that an agent proposed (bin/job-gather, lib/gather_plan.py). Server only.
import { runBin } from './bin.server'
import { clearJobsCache } from './jobs.server'

/** Makes the plan, if it's still what `shown` (the message's text) says, and tries its script. What was done, in Markdown. */
export async function acceptScript(plan: unknown, shown: string, by: string) {
  try {
    return (await runBin('job-gather', ['accept', '--plan', JSON.stringify(plan), '--shown', shown, '--from', by], 180_000)).trim()
  } finally {
    clearJobsCache()
    void import('./agents.server').then((m) => m.syncAgentAuthors()).catch(() => {})
  }
}
