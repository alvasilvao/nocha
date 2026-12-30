// @vitest-environment happy-dom
// Signing in to ChatGPT and the like: the code to type on their page, with a button that copies just it.
import { server } from './ui'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { ClaudeSignIn } from '#/components/ClaudeSignIn'

it('shows the code by itself and copies it', async () => {
  const writeText = vi.fn(() => Promise.resolve())
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  server.beginClaudeLogin.mockResolvedValue({ url: 'https://auth.openai.com/codex/device', say: '', code: false, enter: 'ABCD-12345' })
  render(<ClaudeSignIn provider="openai-codex" name="ChatGPT" />)
  fireEvent.click(await screen.findByRole('button', { name: 'Sign in to ChatGPT' }))
  expect(await screen.findByText('ABCD-12345')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Copy code' }))
  expect(await screen.findByRole('button', { name: 'Copied!' })).toBeTruthy()
  expect(writeText).toHaveBeenCalledExactlyOnceWith('ABCD-12345')
  expect(screen.getByRole('button', { name: 'I’ve signed in' })).toBeTruthy()
})
