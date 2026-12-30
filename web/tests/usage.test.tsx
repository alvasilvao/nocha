// @vitest-environment happy-dom
// Settings → Stats, AI usage: an agent opens to its jobs, a job to its details.
import { server } from './ui'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { JobTabs } from '#/components/agents/JobTabs'
import type { AgentJob } from '#/functions/agents'
import { Usage } from '#/components/settings/Usage'
import { usageReport } from '#/lib/usage'

const now = Date.now()
const line = (cost: number, kind: 'run' | 'reply') => ({ t: now / 1000, job: 'yoga', agent: 'tutor', kind, turns: 3, cost, models: { 'claude-opus-5-5': { cost } } })
const report = usageReport([line(3, 'run'), line(1, 'reply')], { agents: { tutor: { label: 'Tutor', icon: '🎓' } }, jobs: { yoga: { label: 'Yoga', icon: '🧘' } } }, '7', now)

it('opens an agent, then a job in it', async () => {
  server.getUsage.mockResolvedValue(report)
  render(<Usage />)
  const agent = await screen.findByRole('button', { name: /Tutor/ })
  expect(screen.queryByRole('button', { name: /Yoga/ })).toBeNull()
  fireEvent.click(agent)
  fireEvent.click(screen.getByRole('button', { name: /Yoga.*\$3\.00 a run/ }))
  expect(screen.getByText('Runs $3.00 · Replies $1.00 · Opus 5.5')).toBeTruthy()
})

it('another period is asked for', async () => {
  server.getUsage.mockResolvedValue(report)
  render(<Usage />)
  fireEvent.click(await screen.findByRole('button', { name: '30 days' }))
  expect(server.getUsage).toHaveBeenLastCalledWith({ data: '30' })
})

it('says so when it can’t be added up', async () => {
  server.getUsage.mockRejectedValue(new Error('disk gone'))
  render(<Usage />)
  expect(await screen.findByText(/disk gone/)).toBeTruthy()
})

it('shows latest models and loads run details on demand for the selected job', async () => {
  server.getUsage.mockResolvedValue(report)
  server.getRunHistory.mockResolvedValue([
    { ...line(3, 'run'), engine: 'claude', models: { 'claude-opus-5-5': { cost: 3, in: 1234, out: 12, read: 0, write: 10 } } },
  ])
  render(<Usage />)
  fireEvent.click(await screen.findByRole('button', { name: /Tutor/ }))
  fireEvent.click(screen.getByRole('button', { name: /Yoga/ }))
  expect(screen.getAllByText('Opus 5.5 · Latest')).toHaveLength(2)
  expect(server.getRunHistory).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Show run history' }))
  expect(server.getRunHistory).toHaveBeenCalledWith({ data: { job: 'yoga', agent: 'tutor', from: report.bars[0].from } })
  fireEvent.click(await screen.findByText('Opus 5.5'))
  expect(screen.getByText('claude · 3 steps')).toBeTruthy()
  expect(screen.getByText(/1,234 input · 12 output · 0 cache read · 10 cache write/)).toBeTruthy()
})

it('opens the full history from the job without loading the prompt', async () => {
  server.getRunHistory.mockResolvedValue([{ ...line(1, 'run'), cost: null, models: {} }])
  render(<JobTabs j={{ name: 'yoga', log: [] } as unknown as AgentJob} />)
  fireEvent.click(screen.getByRole('button', { name: 'History' }))
  expect(await screen.findByText('Unreported')).toBeTruthy()
  expect(server.getRunHistory).toHaveBeenCalledWith({ data: { job: 'yoga' } })
  expect(server.getTimerDetail).not.toHaveBeenCalled()
})

it('separates supporting model costs and web requests in the Stats overview', async () => {
  const run = {
    ...line(4, 'run'), main: 'opus', searches: { opus: 0, haiku: 2 },
    models: { opus: { cost: 3 }, haiku: { cost: 1 } },
  }
  server.getUsage.mockResolvedValue(usageReport([run], { agents: {}, jobs: {} }, '7', now))
  render(<Usage />)
  expect(await screen.findByText('Supporting · haiku')).toBeTruthy()
  expect(screen.getByText('2 web searches')).toBeTruthy()
  expect(screen.getByText('25%')).toBeTruthy()
})
