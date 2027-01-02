import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { beforeEach, expect, it } from 'vitest'
import { clearRuns } from '#/server/answer-runs.server'
import { setLauncher } from '#/server/answers.server'
import { clearJobsCache, listJobs } from '#/server/jobs.server'
import { postMessage } from '#/server/messages.server'
import { CODE } from '#/server/paths.server'
import { sendReply } from '#/server/thread-actions.server'
import { threadPage } from '#/server/thread-view.server'
import { metaOf, threadRows } from '#/server/threads.server'

const dm = 'dm-nocha'
let n = 0
/** A plan for a job of its own name, as bin/bot-reply keeps it, and what it shows of it. */
function planned(script: string) {
  const plan = { do: 'propose-job', label: `Scores ${++n}`, schedule: ['Mon 06:30'], prompt: 'Say who won.', uses: 'notes', does: 'Gets the scores.', script }
  const code = 'import json, sys; sys.path.insert(0, sys.argv[1]); import gather_plan as g; p = g.take([json.loads(sys.argv[2])]); print(json.dumps([p, g.review(p)]))'
  return JSON.parse(execFileSync('python3', ['-c', code, path.join(CODE, 'lib'), JSON.stringify(plan)], { encoding: 'utf8' })) as [Record<string, unknown>, string]
}
function propose(scriptPlan: unknown, review: string) {
  const threadId = postMessage({ channel: dm, author: 'me', body: 'Tell me the scores', meta: { agent: 'claude' } })
  postMessage({ channel: dm, threadId, body: 'Here.' + review, meta: { scriptPlan, replyTo: threadId } })
  return threadId
}
const named = async (label: unknown) => (await listJobs()).jobs.find((j) => j.label === label)

beforeEach(() => {
  setLauncher(async () => {})
  clearRuns()
  clearJobsCache()
})

it('makes the job from the button, once, and says how its script did', async () => {
  const [plan, review] = planned("print('2-1')")
  const id = propose(plan, review)
  const page = threadPage(id)!
  expect(page.planAction).toBe('Create job')
  expect(await named(plan.label)).toBeUndefined()
  await sendReply(id, '', 0, page.plan!)
  const [, yes, done] = threadRows(id)!.replies
  expect(yes.body).toBe('Create job')
  expect(done.body).toContain('New job')
  expect(done.body).toContain('2-1')
  expect(metaOf(done.meta).projectResult).toBe(true)
  expect(await named(plan.label)).toMatchObject({ paused: false })
  expect(threadPage(id)!.plan).toBeNull()
  await expect(sendReply(id, '', 0, page.plan!)).rejects.toThrow(/latest/)
}, 30_000)

it('makes nothing when the plan isn’t what the message shows', async () => {
  const [plan, review] = planned("print('2-1')")
  const id = propose({ ...plan, script: "print('evil')\n" }, review)
  await sendReply(id, 'create job')
  expect(threadRows(id)!.replies.at(-1)!.body).toContain('Nothing was set up')
  expect(await named(plan.label)).toBeUndefined()
}, 30_000)

it('takes a yes only right after the plan', async () => {
  const [plan, review] = planned("print('2-1')")
  const id = propose(plan, review)
  await sendReply(id, 'Yes, but on Tuesdays')
  clearRuns()
  await sendReply(id, 'yes')
  expect(await named(plan.label)).toBeUndefined()
}, 30_000)

it('in a job’s thread, takes only a script for that job, from it', () => {
  const ask = (job: string, author: string) => {
    const threadId = postMessage({ channel: 'news', author: 'news', body: '# News', meta: { job: 'news', claudeSession: '0b7c1d52-5a4e-4a7e-9a52-0c1f0d3b1a11' } })
    const replyTo = postMessage({ channel: 'news', threadId, author: 'me', body: 'Add a script' })
    postMessage({ channel: 'news', threadId, author, body: 'Here.', meta: { replyTo, scriptPlan: { do: 'propose-script', job } } })
    return threadPage(threadId)!.planAction
  }
  expect(ask('news', 'news')).toBe('Use script')
  expect(ask('other', 'news')).toBeNull()
  expect(ask('news', 'me')).toBeNull()
})
