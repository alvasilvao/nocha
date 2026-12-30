// @vitest-environment happy-dom
// Settings → AI: the models to choose again after a change of AI (components/ModelReview.tsx).
import { server } from './ui'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { ModelReview } from '#/components/ModelReview'
import { ModelSelect, modelOptions } from '#/components/ModelSelect'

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

it('lists the best models first, each kind from its newest, and Claude’s with their numbers', () => {
  const pi = {
    loggedIn: [],
    models: { 'openai-codex': ['gpt-5.6-luna', 'gpt-5.6-sol', 'gpt-6-astra', 'gpt-6.2-sol', 'gpt-6.3-astra'], claude: ['claude-haiku-5-5', 'claude-opus-5', 'claude-opus-5-6'] },
    prices: {
      'openai-codex': { 'gpt-5.6-luna': [0.2, 1.2], 'gpt-5.6-sol': [4, 20], 'gpt-6-astra': [10, 50], 'gpt-6.2-sol': [2, 10], 'gpt-6.3-astra': [8, 40] },
      claude: { 'claude-haiku-5-5': [0.1, 0.5], 'claude-opus-5': [5, 25], 'claude-opus-5-6': [4, 20] },
    } as Record<string, Record<string, [number, number]>>,
  }
  expect(modelOptions('openai-codex', pi).map((o) => o.label)).toEqual(['gpt-6.3-astra', 'gpt-6-astra', 'gpt-6.2-sol', 'gpt-5.6-sol', 'gpt-5.6-luna'])
  expect(modelOptions('claude', pi).map((o) => [o.value, o.label])).toEqual([['claude-opus-5-6', 'Opus 5.6'], ['claude-opus-5', 'Opus 5'], ['claude-haiku-5-5', 'Haiku 5.5']])
  expect(modelOptions('claude', { loggedIn: [], models: {} }).map((o) => o.value)).toEqual(['fable', 'opus', 'sonnet', 'haiku'])
})
