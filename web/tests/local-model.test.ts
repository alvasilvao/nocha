// A model on a server of your own (server/local-model.server.ts): tried before it's saved, and offered with the others.
import fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { aiState } from '#/server/claude-login.server'
import { localServer, removeLocalServer, serverAddress, setLocalServer } from '#/server/local-model.server'
import { ROOT } from '#/server/paths.server'

let ids: string[] = ['tiny:1b']
let asked: (string | undefined)[] = []
const server = http.createServer((req, res) => {
  asked.push(`${req.url} ${req.headers.authorization}`)
  res.setHeader('content-type', 'application/json')
  res.end(JSON.stringify({ data: ids.map((id) => ({ id })) }))
})
let at = ''
const env = path.join(ROOT, '.env')

beforeAll(async () => {
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  fs.mkdirSync(ROOT, { recursive: true })
  fs.writeFileSync(env, 'OTHER=1\n')
  process.env.PI_LOGIN = '/nonexistent'
  process.env.CLAUDE_LOGIN = '/nonexistent'
})
afterAll(() => {
  removeLocalServer()
  delete process.env.PI_LOGIN
  delete process.env.CLAUDE_LOGIN
  server.close()
})

describe('a server of your own', () => {
  it('takes the address people have', () => {
    expect(serverAddress(' http://localhost:11434/ ', false)).toBe('http://localhost:11434/v1')
    expect(serverAddress('http://localhost:11434', true)).toBe('http://host.docker.internal:11434/v1')
    expect(serverAddress('http://127.0.0.1:1234/v1/chat/completions', true)).toBe('http://host.docker.internal:1234/v1')
    expect(serverAddress('https://ai.example/api/v1', true)).toBe('https://ai.example/api/v1')
    for (const bad of ['localhost:11434', 'file:///etc/passwd', 'http://a:b@c', 'http://a/v1?key=x']) expect(() => serverAddress(bad)).toThrow()
  })

  it('is saved once it answers with a model, and then offered', async () => {
    ids = []
    await expect(setLocalServer(at, '', 32768)).rejects.toThrow(/no models/)
    await expect(setLocalServer('http://127.0.0.1:1', '', 32768)).rejects.toThrow(/Nothing answers/)
    await expect(setLocalServer(at, '', 10)).rejects.toThrow(/context size/)
    expect(fs.readFileSync(env, 'utf8')).toBe('OTHER=1\n')
    expect((await aiState()).pi.loggedIn).not.toContain('local')

    ids = ['tiny:1b']
    asked = []
    // serverAddress turns localhost into the host's name when the tests themselves run in Docker.
    if (fs.existsSync('/.dockerenv')) return
    await setLocalServer(at, 'k', 65536)
    expect(asked).toEqual(['/v1/models Bearer k'])
    expect(fs.readFileSync(env, 'utf8')).toBe(`OTHER=1\nLOCAL_MODEL_URL=${at}/v1\nLOCAL_MODEL_KEY=k\nLOCAL_MODEL_CONTEXT=65536\n`)
    const ai = await aiState()
    expect(ai.pi).toEqual({ loggedIn: ['local'], models: { local: ['tiny:1b'] } })
    expect(JSON.stringify(ai)).not.toContain('"k"')

    removeLocalServer()
    expect(await localServer()).toEqual({ url: '', context: 32768, models: [] })
    expect(fs.readFileSync(env, 'utf8')).toBe('OTHER=1\n')
  })
})
