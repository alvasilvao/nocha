// New versions of Nocha, as GitHub's answers say (server/update.server.ts). Never asks the real GitHub.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '#/server/db.server'
import { checkNow, newer, setChecksItself, updateRow, updateState, watchUpdates } from '#/server/update.server'

const live = { release: 'v0.1.0', commit: 'aaa', deployed: true }
const HOUR = 3_600_000
const github = (tag: string | null, { commit = 'bbb', notes = '- Faster', status = 200 } = {}) =>
  vi.fn(async (url: string) => {
    if (status !== 200) return new Response('no', { status })
    if (!tag) return new Response('{"message":"Not Found"}', { status: 404 })
    return url.endsWith('/releases/latest') ? Response.json({ tag_name: tag, body: notes }) : new Response(commit)
  })
const posts = () => db.prepare("SELECT body FROM messages WHERE channel_id = 'nocha-updates' AND hidden_at IS NULL").pluck().all() as string[]

beforeEach(() => {
  db.exec("DELETE FROM messages WHERE channel_id = 'nocha-updates'; DELETE FROM settings WHERE key LIKE 'update_%'")
})

describe('updates', () => {
  it('compares versions by number', () => {
    expect(newer('v0.10.0', 'v0.9.1')).toBe(true)
    expect(newer('v0.9.1', 'v0.10.0')).toBe(false)
    expect(newer('v1.0.0', 'v1.0.0')).toBe(false)
    expect(newer('v0.1.0', null)).toBe(true)
    expect(newer('v1.0.0-rc1', 'v0.1.0')).toBe(false)
    expect(newer(null, null)).toBe(false)
  })

  it('says when a release is newer, and posts it once', async () => {
    const get = github('v0.2.0')
    await checkNow(live, get)
    await checkNow(live, get)
    expect(updateState(live)).toMatchObject({ problem: null, released: true, available: { release: 'v0.2.0', url: 'https://github.com/alvasilvao/nocha/releases/tag/v0.2.0' } })
    expect(updateRow(live)).toBe(true)
    expect(posts()).toHaveLength(1)
    expect(posts()[0]).toContain('- Faster')
    expect(posts()[0]).toContain('[How to update](/settings?section=updates)')
    expect(updateRow({ release: 'v0.2.0', commit: 'bbb' })).toBe(false) // once it's live
    await checkNow(live, github('v0.3.0'))
    expect(posts()).toHaveLength(1)
    expect(posts()[0]).toContain('Nocha v0.3.0 is out')
  })

  it('has nothing new with the same release, none, or one tagged after it went live', async () => {
    await checkNow(live, github('v0.1.0'))
    expect(updateState(live)).toMatchObject({ released: true, available: null })
    await checkNow(live, github(null))
    expect(updateState(live)).toMatchObject({ released: false, available: null, problem: null })
    await checkNow(live, github('v0.2.0', { commit: 'aaa\n' }))
    expect(updateState(live).available).toBe(null)
    await checkNow(live, github('v9/../../x'))
    expect(updateState(live).released).toBe(false)
    expect(posts()).toEqual([])
  })

  it('keeps what it found when GitHub can’t be asked, and says why', async () => {
    await checkNow(live, github('v0.2.0'))
    await checkNow(live, github(null, { status: 403 }))
    expect(updateState(live)).toMatchObject({ problem: 'GitHub answered 403', available: { release: 'v0.2.0' } })
    await checkNow(live, () => Promise.reject(new TypeError('fetch failed')))
    expect(updateState(live).problem).toBe('GitHub can’t be reached')
    await checkNow(live, github('v0.2.0'))
    expect(updateState(live).problem).toBe(null)
  })

  it('looks by itself every 6 hours, sooner after a problem, and not when told not to', async () => {
    const get = github('v0.1.0')
    const t = Date.now()
    await watchUpdates(live, get, t)
    await watchUpdates(live, get, t + 5 * HOUR)
    expect(get).toHaveBeenCalledTimes(1)
    await watchUpdates(live, get, t + 6 * HOUR)
    expect(get).toHaveBeenCalledTimes(2)
    await watchUpdates(live, github(null, { status: 500 }), t + 12 * HOUR)
    await watchUpdates(live, get, t + 13 * HOUR)
    expect(get).toHaveBeenCalledTimes(3)
    setChecksItself(false)
    expect(updateState(live).auto).toBe(false)
    await watchUpdates(live, get, t + 48 * HOUR)
    setChecksItself(true)
    await watchUpdates({ ...live, deployed: false }, get, t + 48 * HOUR) // dev
    vi.stubEnv('NOCHA_SCHEDULER', 'off') // an update's trial, on a copy of the data
    await watchUpdates(live, get, t + 48 * HOUR)
    vi.unstubAllEnvs()
    expect(get).toHaveBeenCalledTimes(3)
  })
})
