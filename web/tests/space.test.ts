import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.resetModules()
})

it('isolates drafts and queues while keeping the legacy browser data for its original space', async () => {
  vi.stubEnv('NOCHA_LEGACY_SPACE', 'old')
  vi.stubEnv('NOCHA_SPACE_ID', 'old')
  const original = await import('#/lib/space')
  vi.resetModules()
  vi.stubEnv('NOCHA_SPACE_ID', 'new')
  const other = await import('#/lib/space')
  for (const key of ['note-draft:Journal', 'nocha-outbox', 'nocha-voice', 'nocha-saved-pages', 'nocha:thread-draft:1']) {
    expect(original.spaceKey(key)).toBe(key)
    expect(other.spaceKey(key)).toBe('new:' + key)
  }
})

it('tags changes with the page identity and reloads when the server has moved', async () => {
  vi.stubEnv('NOCHA_SPACE_ID', 'first')
  const replace = vi.fn()
  vi.stubGlobal('location', { replace })
  const send = vi.fn(async (_url: string, _init: RequestInit) =>
    new Response('changed', { status: 409, headers: { 'x-nocha-space': 'second' } }))
  vi.stubGlobal('fetch', send)
  const { spaceFetch } = await import('#/lib/space')
  await expect(spaceFetch('/_serverFn/save', { method: 'POST', headers: { 'content-type': 'text/plain' } })).rejects.toThrow('Space changed')
  const headers = new Headers(send.mock.calls[0][1].headers)
  expect(headers.get('x-nocha-space')).toBe('first')
  expect(headers.get('content-type')).toBe('text/plain')
  expect(replace).toHaveBeenCalledWith('/')
})

it('blocks stale writes and old browser builds without changing ordinary CLI access', async () => {
  const { wrongSpace } = await import('#/lib/space')
  const post = (path: string, id?: string) =>
    new Request('http://localhost' + path, { method: 'POST', headers: id ? { 'x-nocha-space': id } : undefined })
  for (const path of ['/_serverFn/save', '/api/upload', '/api/voice/transcribe']) {
    expect(wrongSpace(post(path, 'old'), 'new')).toBe(true)
    expect(wrongSpace(post(path), 'new')).toBe(true)
    expect(wrongSpace(post(path, 'new'), 'new')).toBe(false)
    expect(wrongSpace(post(path), '')).toBe(false)
  }
  expect(wrongSpace(post('/api/post'), 'new')).toBe(false)
})
