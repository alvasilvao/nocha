// @vitest-environment happy-dom
// Connectors: where a service's sign-in comes back to (server/connectors.server.ts), and who can use what (components/ReachChips.tsx).
import './ui'
import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { ReachChips } from '#/components/ReachChips'
import { SERVICES } from '#/lib/connector-services'
import { finishSignIn, signInReturn, signInSaid } from '#/server/connectors.server'
import { goesToLogin } from '#/server/request-checks.server'

it('comes back only to the address Nocha is open at', () => {
  expect(signInReturn('https://nocha.example.ts.net', 'nocha.example.ts.net')).toBe('https://nocha.example.ts.net/api/connector-signin')
  expect(signInReturn('http://localhost:8787', 'localhost:8787')).toBe('http://localhost:8787/api/connector-signin')
  for (const [origin, host] of [['https://evil.example', 'localhost:8787'], ['javascript:x', ''], ['', null]] as const) expect(() => signInReturn(origin, host)).toThrow('its own address')
})

it('someone signed out signs in to Nocha first', () => {
  const asked = (path: string) => goesToLogin(new Request(`https://n.ts.net${path}`, { headers: { accept: 'text/html' } }), path)
  expect(asked('/api/connector-signin')).toBe(true)
  expect(asked('/api/post')).toBe(false)
})

it('a made-up answer connects nothing, and says so once', async () => {
  await finishSignIn(new URLSearchParams({ state: 'made-up', code: 'x' }))
  expect(signInSaid()).toMatchObject({ ok: false, text: expect.stringContaining('press Connect again') })
  expect(signInSaid()).toBeNull()
})

it('each service can be connected: its own page, or steps to a key', () => {
  for (const s of SERVICES) {
    expect(new URL(s.url).protocol).toBe('https:')
    expect(!!s.signIn !== !!s.key).toBe(true)
  }
})

it('shows the web and connectors, and one that isn’t set up', () => {
  const { container, rerender } = render(<ReachChips whose="job" reach={{ web: true, connectors: [{ id: 'notion', name: 'Notion', there: true }, { id: 'x', name: 'x', there: false }] }} />)
  expect(container.textContent).toBe(' Web Notion x (not set up)')
  expect(screen.getByTitle('It may use Notion')).toBeTruthy()
  rerender(<ReachChips whose="job" reach={{ web: false, connectors: [] }} />)
  expect(container.textContent).toBe('')
})
