// @vitest-environment happy-dom
// Settings → Phone & devices, once Nocha has its address: the devices, and the switch that keeps it on the Tailscale network.
import { server } from './ui'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it } from 'vitest'
import { PhoneAccess } from '#/components/PhoneAccess'

const access = (on: 'funnel' | 'tailnet') => ({
  bundled: { state: 'running', dnsName: 'nocha.tail.ts.net', serving: on, wanted: on },
  address: 'https://nocha.tail.ts.net',
  devices: [
    { id: 'd1', name: 'iPhone', here: true, passkeyId: 'p1', rpId: 'nocha.tail.ts.net', createdAt: 1, lastSeenAt: 2 },
    { id: 'd2', name: 'Laptop', here: false, passkeyId: 'p2', rpId: 'nocha.tail.ts.net', createdAt: 1, lastSeenAt: 2 },
  ],
  passkeys: [{ id: 'p3', name: 'Old phone', rpId: 'nocha.tail.ts.net' }],
  code: null,
  start: { state: 'idle', button: false },
})

it('lists the devices and the passkeys no device uses, each to remove', async () => {
  server.getAccess.mockResolvedValue(access('funnel'))
  render(<PhoneAccess />)
  expect((await screen.findByText('iPhone')).textContent).toBe('iPhone · this one')
  expect(screen.getByText('iPhone').closest('ul')!.children).toHaveLength(3)
  fireEvent.click(screen.getByRole('button', { name: 'Remove Laptop' }))
  expect(await screen.findByText('Remove Laptop?')).toBeTruthy()
})

it.each([
  ['funnel', 'false', false],
  ['tailnet', 'true', true],
] as const)('on %s, the switch says so and asks for the other', async (now, checked, funnel) => {
  server.getAccess.mockResolvedValue(access(now))
  render(<PhoneAccess />)
  const only = await screen.findByRole('switch', { name: 'Only on my Tailscale network' })
  expect(only.getAttribute('aria-checked')).toBe(checked)
  fireEvent.click(only)
  await waitFor(() => expect(server.changeFunnel).toHaveBeenCalledExactlyOnceWith({ data: funnel }))
})

it('before it’s signed in, says a Tailscale account is needed, and how it works', async () => {
  server.getAccess.mockResolvedValue({ ...access('funnel'), bundled: { state: 'needs-login' }, address: null, devices: [], passkeys: [] })
  render(<PhoneAccess />)
  expect(await screen.findByText(/You need a Tailscale account/)).toBeTruthy()
  expect(screen.getByText('How it works')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Connect Tailscale' })).toBeTruthy()
})

it('explains how to enable management for a remote passkey', async () => {
  server.getAccess.mockResolvedValue(null)
  render(<PhoneAccess />)
  expect(await screen.findByText(/enable admin access/)).toBeTruthy()
  expect(screen.queryByRole('switch')).toBeNull()
})

it('offers a per-passkey admin switch on the host', async () => {
  server.getAccess.mockResolvedValue({ ...access('funnel'), local: true })
  render(<PhoneAccess />)
  fireEvent.click(await screen.findByRole('switch', { name: 'Old phone' }))
  await waitFor(() => expect(server.setAdmin).toHaveBeenCalledWith({ data: { id: 'p3', enabled: true } }))
})
