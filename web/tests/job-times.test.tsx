// @vitest-environment happy-dom
// A job's Change times (components/agents/JobForm.tsx TimesForm): its own time zone, or mine.
import { server } from './ui'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { TimesForm } from '#/components/agents/JobForm'
import type { AgentJob } from '#/functions/agents'
import { timesWords } from '#/lib/schedule-words'

const job = (timezone?: string): AgentJob => ({
  name: 'rome', label: 'Rome', icon: '🌤️', post: { kind: 'channel' }, template: null, model: '', models: [], pinned: false, instructions: '', ownPrompt: false,
  schedule: ['07:00'], timezone, paused: false, when: 'daily 07:00', next: null, last: null, result: 'never', log: [], access: [], reach: { web: false, connectors: [] },
})
const zone = () => screen.getByRole('combobox', { name: 'Time zone' })

it('follows me unless it’s given one', async () => {
  server.setJobSchedule.mockResolvedValue({ schedule: ['07:00'] })
  const done = vi.fn()
  render(<TimesForm j={job()} onDone={done} />)
  expect(zone().textContent).toBe('Yours, wherever you are')
  fireEvent.click(zone())
  fireEvent.change(screen.getByRole('textbox', { name: 'Search: Time zone' }), { target: { value: 'rome' } })
  fireEvent.click(screen.getByRole('option'))
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(done).toHaveBeenCalled())
  expect(server.setJobSchedule).toHaveBeenCalledExactlyOnceWith({ data: { job: 'rome', times: ['07:00'], timezone: 'Europe/Rome' } })
})

it('only its times changed: its zone isn’t sent', async () => {
  server.setJobSchedule.mockResolvedValue({ schedule: ['08:00'] })
  render(<TimesForm j={job('Europe/Rome')} onDone={() => {}} />)
  expect(zone().textContent).toBe('Europe/Rome')
  fireEvent.change(screen.getByRole('textbox', { name: 'Time 1' }), { target: { value: '08:00' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(server.setJobSchedule).toHaveBeenCalledExactlyOnceWith({ data: { job: 'rome', times: ['08:00'] } }))
})

it('says it with its times', () => {
  expect(timesWords(['07:00', 'Sun 21:00'])).toBe('every day at 07:00 · Sun at 21:00')
  expect(timesWords(['07:00'], 'America/New_York')).toBe('every day at 07:00 (New York time)')
})
