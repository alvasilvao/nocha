// New versions of Nocha, as the page reads them from the helper's files (server/update.server.ts).
import fs from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '#/server/db.server'
import { UPDATE_DIR, requestCheck, requestUpdate, stepOf, updateRow, updateState, watchUpdates } from '#/server/update.server'

const put = (file: string, text: string) => fs.writeFileSync(path.join(UPDATE_DIR, file), text)
const s = () => Math.floor(Date.now() / 1000)
const found = (target = 'abc', extra = '') =>
  put('status', `checked=${s()}\nproblem=\nblocked=\nrelease=\ntarget=${target}\ncount=2\n${extra}commit=1 Faster = better\ncommit=2 A *fix*\n`)
const posts = () => db.prepare("SELECT body FROM messages WHERE channel_id = 'nocha-updates' AND hidden_at IS NULL").pluck().all() as string[]

beforeEach(() => {
  fs.rmSync(UPDATE_DIR, { recursive: true, force: true })
  fs.mkdirSync(UPDATE_DIR, { recursive: true })
  put('alive', String(s()))
  db.exec("DELETE FROM messages WHERE channel_id = 'nocha-updates'; DELETE FROM settings WHERE key = 'update_told'")
})

describe('updates', () => {
  it('has nothing to say without the helper, and refuses to ask it', () => {
    found()
    put('alive', String(s() - 600))
    expect(updateState().helper).toBe(false)
    expect(updateRow()).toBe(null)
    expect(() => requestUpdate()).toThrow('helper')
    expect(() => requestCheck()).toThrow('helper')
    expect(fs.existsSync(path.join(UPDATE_DIR, 'update'))).toBe(false)
  })

  it('shows what is new, until it is live', () => {
    found()
    expect(updateState().available).toEqual({ target: 'abc', release: null, count: 2, changes: ['Faster = better', 'A *fix*'] })
    expect(updateRow()).toBe('available')
    expect(updateState(Date.now(), 'abc').available).toBe(null)
  })

  it('asks for an update with only a time, and not when it can’t go in', () => {
    expect(() => requestUpdate()).toThrow('nothing new')
    found('abc', 'blocked=It has commits of its own\n')
    expect(updateRow()).toBe(null)
    expect(() => requestUpdate()).toThrow('commits of its own')
    found()
    requestUpdate()
    expect(fs.readFileSync(path.join(UPDATE_DIR, 'update'), 'utf8')).toMatch(/^\d+$/)
    expect(updateRow()).toBe('updating')
  })

  it('follows an update, and one that failed', () => {
    found()
    put('run', `state=updating\nstarted=${s()}\nended=\nproblem=\n`)
    put('update.log', '\x1b[1mBuilding nocha:x (a few minutes)\x1b[0m\nstuff\n\x1b[1mTrying nocha:x on port 8788\x1b[0m\n')
    expect(updateState().run).toMatchObject({ state: 'updating', step: 'Trying it on a copy of your data' })
    expect(stepOf('')).toBe('Getting the new version')
    put('alive', String(s() - 600))
    expect(updateState().run?.state).toBe('failed')
    put('alive', String(s()))
    put('run', `state=failed\nstarted=1\nended=${s()}\nproblem=it broke\n`)
    expect(updateState().run).toMatchObject({ state: 'failed', problem: 'it broke' })
    expect(updateRow()).toBe('failed')
  })

  it('posts a new version once, and without releases at most once a day', () => {
    found()
    watchUpdates()
    watchUpdates()
    expect(posts()).toHaveLength(1)
    expect(posts()[0]).toContain('- A \\*fix\\*')
    found('def')
    watchUpdates()
    expect(posts()[0]).toContain('new version')
    expect(db.prepare("SELECT value FROM settings WHERE key = 'update_told'").pluck().get()).toMatch(/^abc /)
    watchUpdates(Date.now() + 25 * 3_600_000) // the helper is stale by then: nothing
    expect(db.prepare("SELECT value FROM settings WHERE key = 'update_told'").pluck().get()).toMatch(/^abc /)
    db.prepare("UPDATE settings SET value = ? WHERE key = 'update_told'").run(`abc ${Date.now() - 25 * 3_600_000}`)
    watchUpdates()
    expect(db.prepare("SELECT value FROM settings WHERE key = 'update_told'").pluck().get()).toMatch(/^def /)
    found('123', 'release=v1.0.0\n') // a release is told right away
    watchUpdates()
    expect(posts()).toHaveLength(1)
    expect(posts()[0]).toContain('Nocha v1.0.0 is out')
  })
})
