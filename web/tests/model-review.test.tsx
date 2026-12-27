// @vitest-environment happy-dom
// Settings → AI: the models to choose again after a change of AI (components/ModelReview.tsx).
import { server } from './ui'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { ModelReview } from '#/components/ModelReview'
import { ModelSelect } from '#/components/ModelSelect'

const pi = { loggedIn: ['openai'], models: { openai: ['big', 'small'], local: ['q'] }, prices: { openai: { big: [5, 30] as [number, number] } } }
const row = (key: string, label: string, was: string, more = {}) => ({ key, kind: 'job', id: key, label, icon: '', was, why: 'switched', provider: 'openai', default: true, ...more })
const shown = (saved = vi.fn()) => render(<ModelReview inUse="openai" name="OpenAI API" pi={pi} onSaved={saved} />)

it('says nothing when there is nothing to choose', async () => {
  server.getModelReview.mockResolvedValue([])
  shown()
  await waitFor(() => expect(server.getModelReview).toHaveBeenCalled())
  expect(screen.queryByRole('region')).toBeNull()
  expect(server.suggestModels).not.toHaveBeenCalled()
})

it('saves what was suggested only once approved, the default where nothing was', async () => {
  server.getModelReview.mockResolvedValue([row('job:a', 'Brief', 'haiku'), row('job:b', 'Scout', 'opus')])
  server.suggestModels.mockResolvedValue({ 'job:a': 'openai/small' })
  server.saveModels.mockResolvedValue([])
  const saved = vi.fn()
  shown(saved)
  await waitFor(() => expect(screen.getByRole('combobox', { name: 'Model for Brief' }).textContent).toContain('small'))
  expect(screen.getByRole('combobox', { name: 'Model for Scout' }).textContent).toContain('The default')
  expect(screen.getByText(/every run costs money/)).toBeTruthy()
  expect(server.saveModels).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Use these' }))
  await waitFor(() => expect(saved).toHaveBeenCalled())
  expect(server.saveModels).toHaveBeenCalledWith({ data: [{ key: 'job:a', model: 'openai/small' }, { key: 'job:b', model: '' }] })
  expect(screen.queryByRole('region')).toBeNull()
})

it('never puts one of your own server on the default', async () => {
  server.getModelReview.mockResolvedValue([row('job:a', 'Diary', 'local/z', { why: 'gone', provider: 'local', default: false })])
  server.suggestModels.mockResolvedValue({})
  shown()
  await waitFor(() => expect(screen.queryByText(/Finding/)).toBeNull())
  expect(screen.getByRole('combobox', { name: 'Model for Diary' }).textContent).toContain('Pick a model')
  expect(screen.queryByRole('button', { name: /default/ })).toBeNull()
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Use these' }).disabled).toBe(true)
})

it('the default will do while no suggestions come', async () => {
  server.getModelReview.mockResolvedValue([row('job:a', 'Brief', 'haiku')])
  server.suggestModels.mockRejectedValue(new Error('no'))
  server.saveModels.mockResolvedValue([])
  shown()
  fireEvent.click(await screen.findByRole('button', { name: 'Use the default' }))
  await waitFor(() => expect(server.saveModels).toHaveBeenCalledWith({ data: [{ key: 'job:a', model: '' }] }))
})

it('a form says when its model was chosen for another AI', async () => {
  server.getAi.mockResolvedValue({ choice: { engine: 'pi', model: 'openai/big' }, pi })
  render(<ModelSelect value="" onChange={() => {}} chosen={['opus']} />)
  expect(await screen.findByText(/opus was chosen for another AI/)).toBeTruthy()
})
