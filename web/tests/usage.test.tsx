// @vitest-environment happy-dom
// Settings → Stats, AI usage: an agent opens to its jobs, a job to its details.
import { server } from './ui'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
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
