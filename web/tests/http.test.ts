// readJson and errorResponse: what /api/post, /api/thread-status and /api/perf answer.
import { describe, expect, it } from 'vitest'
import { HttpError, TooLarge, errorResponse, readJson } from '#/server/http.server'
import { PostRejected } from '#/server/messages.server'

const post = (body: string, type = 'application/json') =>
  new Request('http://127.0.0.1/api/x', { method: 'POST', headers: { 'content-type': type }, body })

const status = async (p: Promise<unknown>) => {
  try {
    await p
    return 200
  } catch (e) {
    return (await errorResponse(e, 'test', 400)).status
  }
}

describe('readJson', () => {
  it('reads a JSON body', async () => {
    expect(await readJson(post('{"a":1}', 'application/json; charset=utf-8'), 100)).toEqual({ a: 1 })
  })
  it('refuses other types, even ones that only mention JSON (415)', async () => {
    expect(await status(readJson(post('{}', 'text/plain; x=application/json'), 100))).toBe(415)
  })
  it('refuses a body that is not JSON (400) or too large (413)', async () => {
    expect(await status(readJson(post('nope'), 100))).toBe(400)
    expect(await status(readJson(post('"' + 'x'.repeat(200) + '"'), 100))).toBe(413)
  })
})

describe('errorResponse', () => {
  it('answers an HttpError with its status and message', async () => {
    const r = errorResponse(new PostRejected('channel is required'), 'test')
    expect(r.status).toBe(400)
    expect(await r.json()).toEqual({ error: 'channel is required' })
    expect(errorResponse(new TooLarge(), 'test').status).toBe(413)
    expect(errorResponse(new HttpError('gone', 410), 'test').status).toBe(410)
  })
  it('answers anything else with the given status', () => {
    expect(errorResponse(new Error('bad shape'), 'test', 400).status).toBe(400)
  })
})
