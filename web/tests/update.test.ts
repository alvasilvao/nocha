// New versions of Nocha, as GitHub's answers say (server/update.server.ts). Never asks the real GitHub.
import fs from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '#/server/db.server'
import { UPDATE_DIR, checkNow, newer, requestUpdate, setChecksItself, stepOf, updateRow, updateState, watchUpdates, requestTailscale, tailscaleStart } from '#/server/update.server'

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
    expect(updateRow(live)).toBe('available')
    expect(posts()).toHaveLength(1)
    expect(posts()[0]).toContain('- Faster')
    expect(posts()[0]).toContain('[Update](/settings?section=updates)')
    expect(updateRow({ release: 'v0.2.0', commit: 'bbb' })).toBe(null) // once it's live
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

describe('the updater', () => {
  const now = Date.now()
  const s = (t = now) => String(Math.floor(t / 1000))
  const put = (file: string, body: string) => {
    fs.mkdirSync(UPDATE_DIR, { recursive: true })
    fs.writeFileSync(path.join(UPDATE_DIR, file), body)
  }
  beforeEach(() => {
    fs.rmSync(UPDATE_DIR, { recursive: true, force: true })
    vi.stubEnv('NOCHA_INSTALLED', '1') // a clone's updater never updates it
    return () => void vi.unstubAllEnvs()
  })

  it('is a button only while it runs, and asks with nothing but the time', async () => {
    await checkNow(live, github('v0.2.0'), now)
    expect(updateState(live, now)).toMatchObject({ updater: false, run: null, fresh: true })
    expect(updateState(live, now + HOUR).fresh).toBe(false)
    expect(() => requestUpdate(live, now)).toThrow('isn’t running')
    put('alive', s(now - 200_000))
    expect(updateState(live, now).updater).toBe(false)
    put('alive', s())
    requestUpdate(live, now)
    expect(fs.readFileSync(path.join(UPDATE_DIR, 'update'), 'utf8')).toMatch(/^\d+$/)
    expect(updateState(live, now).run).toMatchObject({ state: 'updating', step: 'Starting' })
    expect(updateRow(live, now)).toBe('updating')
  })

  it('has nothing to ask for without a newer release', async () => {
    put('alive', s())
    await checkNow(live, github('v0.1.0'), now)
    expect(() => requestUpdate(live, now)).toThrow('nothing new')
  })

  it('starts Tailscale when asked, and says how that went', () => {
    expect(tailscaleStart(now)).toEqual({ button: false, state: null, problem: null })
    expect(() => requestTailscale(now)).toThrow('isn’t running')
    put('alive', s())
    requestTailscale(now)
    expect(fs.readFileSync(path.join(UPDATE_DIR, 'tailscale'), 'utf8')).toMatch(/^\d+$/)
    expect(tailscaleStart(now).state).toBe('starting')
    fs.rmSync(path.join(UPDATE_DIR, 'tailscale'))
    put('tailscale.run', `state=starting\nat=${s()}\nproblem=\n`)
    expect(tailscaleStart(now).state).toBe('starting')
    put('tailscale.run', `state=failed\nat=${s()}\nproblem=no such image\n`)
    expect(tailscaleStart(now)).toEqual({ button: true, state: 'failed', problem: 'no such image' })
    // Started, but Nocha still hears nothing: the button again.
    put('tailscale.run', `state=done\nat=${s(now - 60_000)}\nproblem=\n`)
    expect(tailscaleStart(now).state).toBeNull()
  })

  it('says how it’s going and how it went', () => {
    put('alive', s())
    put('run', `state=updating\nstarted=${s()}\nended=\nproblem=\n`)
    put('update.log', '  … Downloading Nocha v0.2.0\n  \x1b[32m✓\x1b[0m Downloading Nocha v0.2.0\n')
    expect(updateState(live, now).run?.step).toBe('Downloading the new version')
    expect(stepOf('  … Adding Claude Code\n\x1b[1mTrying nocha:1\x1b[0m\n')).toBe('Trying it on a copy of your data')
    expect(stepOf('Trying nocha:1\nA run is going: waiting\n')).toBe('Waiting for a job to finish')
    expect(stepOf('Trying nocha:1\nSwitching: a → b\n')).toContain('Switching')
    put('run', `state=failed\nstarted=1\nended=${s()}\nproblem=no room = none\n`)
    expect(updateState(live, now).run).toMatchObject({ state: 'failed', problem: 'no room = none' })
  })
})
