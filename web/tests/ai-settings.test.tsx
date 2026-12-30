// @vitest-environment happy-dom
// Settings → AI: the row of the AI in use says when it's signed out, and a key is hidden as it's pasted.
import { server } from './ui'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, it } from 'vitest'
import { AiSettings } from '#/components/AiSettings'

const ai = (loggedIn: string[]) => ({
  choice: { engine: 'pi', model: 'openai/gpt-6.2-sol' },
  claude: false,
  local: { url: '', context: 32768, models: [] },
  searchKey: false,
  pi: { loggedIn, models: { openai: ['gpt-6.2-sol'] } },
})
beforeEach(() => void server.getModelReview.mockResolvedValue([]))
const row = async () => (await screen.findByRole('button', { name: /OpenAI API/, expanded: true })).textContent

it('says In use only while it’s signed in', async () => {
  server.getAi.mockResolvedValue(ai(['openai']))
  const { unmount } = render(<AiSettings onChanged={() => {}} />)
  expect(await row()).toContain('In use')
  unmount()
  server.getAi.mockResolvedValue(ai([]))
  render(<AiSettings onChanged={() => {}} />)
  expect(await row()).toContain('Not signed in')
  expect(await row()).not.toContain('In use')
})

it('hides a key as it’s pasted', async () => {
  server.getAi.mockResolvedValue(ai([]))
  server.beginClaudeLogin.mockResolvedValue({ url: 'https://x.test', say: 'Make an API key and paste it here.', code: true })
  render(<AiSettings onChanged={() => {}} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Add OpenAI API key' }))
  expect((await screen.findByPlaceholderText('Paste it here')).getAttribute('type')).toBe('password')
})
