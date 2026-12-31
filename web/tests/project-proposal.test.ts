import { beforeEach, expect, it } from 'vitest'
import { postMessage } from '#/server/messages.server'
import { listAgentInfo } from '#/server/agents.server'
import { projectLinks } from '#/server/projects.server'
import { sendReply } from '#/server/thread-actions.server'
import { threadRows } from '#/server/threads.server'
import { projectProposal } from '#/server/project-proposal.server'
import { listJobs } from '#/server/jobs.server'
import { db } from '#/server/db.server'
import { setLauncher } from '#/server/answers.server'
import { clearRuns } from '#/server/answer-runs.server'
import { read, vault } from './helpers'

const channel = 'dm-nocha'
const plan = {
  do: 'propose-project', name: 'Garden', agentName: 'garden', description: 'Grow herbs', icon: '🌱',
  instructions: 'Help with sowing.', overview: '## Priorities\nPlant basil', write: true, remember: true,
  notes: [{ title: 'Seeds', body: 'Basil' }],
  jobs: [{ label: 'Garden review', schedule: ['Sun 09:00'], prompt: 'Check the planting log.' }],
}
beforeEach(() => {
  db.exec('DELETE FROM projects; DELETE FROM sections')
  vault({ 'Work/README': 'Keep this', 'Work/Seeds': 'My seeds' })
  setLauncher(async () => {})
  clearRuns()
})

function propose(projectProposal: unknown) {
  const threadId = postMessage({ channel, author: 'me', body: 'Make a project', meta: { agent: 'claude' } })
  postMessage({ channel, threadId, body: 'Here’s my plan.', meta: { projectProposal, replyTo: threadId } })
  return threadId
}

it('shows only a proposal until confirmation, then creates the scoped agent, notes and scheduled job', async () => {
  const id = propose(plan)
  expect(projectLinks()).toEqual([])
  expect(read('Projects/Garden/Seeds')).toBeNull()
  const review = threadRows(id)!.replies[0].body
  expect(review).toContain('web on')
  expect(review).toContain('Sun 09:00')
  expect(review).toContain('Plant basil')
  expect(review).toContain('Create project')
  await sendReply(id, 'Yes!')
  const result = threadRows(id)!.replies.at(-1)!.body
  expect(result).toContain('[Open project]')
  expect(result).toContain('Scheduled Garden review')
  expect(projectLinks()).toMatchObject([{ channel: 'dm-garden', remember: 1 }])
  expect((await listAgentInfo()).agents.find((a) => a.id === 'garden')?.dm?.web).toBe(true)
  expect(read('Projects/Garden/README')).toContain('Plant basil')
  expect(read('Projects/Garden/Seeds')).toContain('Basil')
  expect((await listJobs()).jobs.find((j) => j.name === 'garden-review')?.agent).toBe('garden')
})

it('accepts only the revised proposal, preserving existing files and disabling memory for read-only access', async () => {
  const id = propose(plan)
  const { id: replyTo } = await sendReply(id, 'Yes, but use Work without edits or jobs')
  expect(projectLinks()).toEqual([])
  clearRuns()
  const revised = { ...plan, existing: 'Work', web: false, write: false, remember: false, jobs: [] }
  postMessage({ channel, threadId: id, body: 'Revised.', meta: { replyTo, projectProposal: revised } })
  expect(threadRows(id)!.replies.at(-1)!.body).toContain('web off')
  await sendReply(id, 'Create project')
  const agent = (await listAgentInfo()).agents.find((a) => 'dm-' + a.id === projectLinks()[0].channel)
  expect(agent?.dm?.web).toBe(false)
  expect(projectLinks()).toMatchObject([{ folder: 'Work', memory: null }])
  expect(read('Work/README')).toBe('Keep this')
  expect(read('Work/Seeds')).toBe('My seeds')
  expect(threadRows(id)!.replies.at(-1)!.body).toContain('Skipped note')
})

it('rejects invalid proposals and ignores approvals after a later message', async () => {
  expect(() => projectProposal({ ...plan, notes: [{ title: '../Escape', body: 'x' }] })).toThrow()
  expect(() => projectProposal({ ...plan, jobs: [{ ...plan.jobs[0], schedule: ['bad'] }] })).toThrow()
  const id = propose(plan)
  postMessage({ channel, threadId: id, body: 'Different question?' })
  await sendReply(id, 'yes')
  clearRuns()
  expect(projectLinks()).toEqual([])
})
