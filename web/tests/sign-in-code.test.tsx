// @vitest-environment happy-dom
// Signing in to ChatGPT and the like: the code to type on their page, with a button that copies just it.
import { server } from './ui'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { AskHost } from '#/components/Ask'
import { ProviderSignIn } from '#/components/ProviderSignIn'

it('shows the code by itself and copies it', async () => {
  const writeText = vi.fn(() => Promise.resolve())
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  server.beginProviderLogin.mockResolvedValue({ url: 'https://auth.openai.com/codex/device', say: '', code: false, enter: 'ABCD-12345' })
  render(<ProviderSignIn provider="openai-codex" name="ChatGPT" />)
  fireEvent.click(await screen.findByRole('button', { name: 'Sign in to ChatGPT' }))
  expect(await screen.findByText('ABCD-12345')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Copy code' }))
  expect(await screen.findByRole('button', { name: 'Copied!' })).toBeTruthy()
  expect(writeText).toHaveBeenCalledExactlyOnceWith('ABCD-12345')
})

const start = async (props: Partial<Parameters<typeof ProviderSignIn>[0]>) => {
  server.beginProviderLogin.mockResolvedValue({ url: 'https://auth.openai.com/codex/device', say: '', code: false, enter: 'ABCD-12345' })
  render(<ProviderSignIn provider="openai-codex" name="ChatGPT" {...props} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Sign in to ChatGPT' }))
  await screen.findByText(/Waiting for you to sign in/)
}

it('goes on by itself once they have signed in, past a look that failed', async () => {
  const onSignedIn = vi.fn()
  server.getLoginProgress.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ going: true }).mockResolvedValue({ going: false, ok: true })
  await start({ onSignedIn })
  expect(await screen.findByText(/Signed in/, {}, { timeout: 9000 })).toBeTruthy()
  expect(onSignedIn).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ loggedIn: true }), true)
  expect(server.getLoginProgress).toHaveBeenCalledTimes(3)
}, 12_000)

it('says when it gave up, with the button to start again', async () => {
  server.getLoginProgress.mockResolvedValue({ going: false, ok: false, said: 'Gave up after 10 minutes.' })
  await start({})
  expect(await screen.findByText('Gave up after 10 minutes.', {}, { timeout: 5000 })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Sign in to ChatGPT' })).toBeTruthy()
})

it('signs out only once confirmed', async () => {
  const onSignedOut = vi.fn()
  server.signOutOfAi.mockResolvedValue({ ok: true })
  render(
    <>
      <ProviderSignIn provider="openai-codex" name="ChatGPT" signedIn inUse onSignedOut={onSignedOut} />
      <AskHost />
    </>,
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }))
  expect(await screen.findByText(/jobs and answers stop/)).toBeTruthy()
  expect(server.signOutOfAi).not.toHaveBeenCalled()
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Sign out' }))
  await waitFor(() => expect(onSignedOut).toHaveBeenCalledOnce())
  expect(server.signOutOfAi).toHaveBeenCalledExactlyOnceWith({ data: 'openai-codex' })
})
