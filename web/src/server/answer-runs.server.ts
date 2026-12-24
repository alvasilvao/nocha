// The answers in progress: what a page shows while the bot answers. Kept in memory, told by the ones
// who start, stop and hear from them (answers.server.ts). Server only.
import { execFile } from 'node:child_process'
import { notify } from './bus.server'
import { replyCommand } from './paths.server'

/** What a page shows while the bot answers. */
export type RunView = {
  replyId: number
  state: 'queued' | 'running'
  startedAt: number
  steps: string[]
  /** The agent asked with @, by name; else whoever answers in that thread. */
  who?: string
}
type Run = RunView & { threadId: number; channelId: string; unit: string; updatedAt: number; checking?: boolean }

const g = globalThis as unknown as { __nochaRuns?: Map<number, Run> }
/** Answers in progress, by my reply's id. In memory: a Nocha restart forgets them, and the next
 *  status from bot-reply (or its answer) brings them back. */
export const runs = (g.__nochaRuns ??= new Map())

/** A run for a reply whose unit is gone without a word (crashed, killed) is forgotten after this. */
const SILENT_MS = 60_000

/**
 * Asks the reply command (`running <unit>`), in the background, whether a silent run is still there.
 * Gone: the run is forgotten and its channel's pages refresh. Still there: asked again in SILENT_MS.
 */
function checkUnit(r: Run) {
  if (r.checking) return
  r.checking = true
  const asked = r.updatedAt
  const cmd = replyCommand()
  if (!cmd) return
  execFile(cmd, ['running', r.unit], { encoding: 'utf8', timeout: 3000 }, (_err, out) => {
    r.checking = false
    // It exits non-zero for anything but running (inactive, failed, unknown), so go by what it says.
    const state = String(out ?? '').trim()
    if (state === 'active' || state === 'activating') {
      r.updatedAt = Date.now()
      return
    }
    if (runs.get(r.replyId) !== r || r.updatedAt !== asked) return // a status came meanwhile
    runs.delete(r.replyId)
    notify(r.channelId)
  })
}

/** The thread's run in progress, if any (the newest). */
export function runOf(threadId: number): RunView | null {
  let found: Run | null = null
  for (const r of runs.values()) {
    if (r.threadId !== threadId) continue
    // Nothing heard for a while: check the unit is still there (shown as running until we know).
    if (Date.now() - r.updatedAt > SILENT_MS && r.unit) checkUnit(r)
    if (!found || r.replyId > found.replyId) found = r
  }
  return found && { replyId: found.replyId, state: found.state, startedAt: found.startedAt, steps: found.steps, who: found.who }
}

export const replyRunning = (replyId: number) => runs.has(replyId)

/** A new version of a post replaced it (messages.server.ts): its answers in progress go with it. */
export function moveRuns(oldId: number, newId: number) {
  for (const r of runs.values()) if (r.threadId === oldId) r.threadId = newId
}

/** Tests: forget every run. */
export const clearRuns = () => runs.clear()
