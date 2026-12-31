// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ConnectionProvider } from '#/components/ConnectionProvider'
import { ConnectionStatus } from '#/components/ConnectionStatus'

const net = vi.hoisted(() => ({ offline: false, waiting: 0 }))
vi.mock('#/lib/offline', () => ({ deviceOffline: () => net.offline, useOffline: () => net.offline }))
vi.mock('#/lib/outbox', () => ({ useOutbox: () => Array(net.waiting).fill({}) }))

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const show = (place: 'logo' | 'add' | 'header') => (
  <ConnectionProvider><ConnectionStatus place={place} /></ConnectionProvider>
)

it.each(['logo', 'add', 'header'] as const)('shows offline status at %s until reconnected', (place) => {
  Object.assign(net, { offline: true, waiting: 2 })
  const { rerender } = render(show(place))
  expect(screen.getByRole('status').title).toBe('Offline · saved copy · 2 waiting')
  expect(!!screen.queryByText('Offline')).toBe(place === 'logo')
  expect(screen.getByText('2')).toBeTruthy()
  Object.assign(net, { offline: false, waiting: 0 })
  rerender(show(place))
  expect(screen.queryByRole('status')).toBeNull()
})

it('only shows sending for a slow queue', () => {
  vi.useFakeTimers()
  Object.assign(net, { offline: false, waiting: 1 })
  render(show('logo'))
  expect(screen.queryByRole('status')).toBeNull()
  act(() => { vi.advanceTimersByTime(2000) })
  expect(screen.getByRole('status').title).toBe('Sending · 1 waiting')
})
