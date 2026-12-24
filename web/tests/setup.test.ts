// What's left to set up (server/setup.server.ts), as the home list shows it.
import fs from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '#/server/db.server'
import { postMessage } from '#/server/messages.server'
import { ROOT } from '#/server/paths.server'
import { claudeIsIn, deviceSeen, ownDictation, setupSteps } from '#/server/setup.server'
import { TS_DIR, forgetBundled } from '#/server/tailscale.server'

const setupLeft = (r: Request) => setupSteps(r).left
const here = new Request('http://127.0.0.1:8787/')
const from = (host: string) => new Request('http://127.0.0.1:8787/', { headers: { host, 'x-forwarded-for': '100.64.0.7' } })
const at = (name: string) => {
  fs.mkdirSync(TS_DIR, { recursive: true })
  fs.writeFileSync(path.join(TS_DIR, 'status.json'), JSON.stringify({ BackendState: 'Running', Self: { DNSName: `${name}.`, UserID: 1 } }))
  forgetBundled()
}
const history = path.join(ROOT, 'state', 'notes-history')
const job = path.join(ROOT, 'jobs', 'setup-test')

beforeEach(() => {
  db.exec("DELETE FROM settings WHERE key = 'name' OR key LIKE 'setup_%' OR key LIKE 'device_seen:%'")
  for (const f of [TS_DIR, history, path.join(ROOT, 'jobs')]) fs.rmSync(f, { recursive: true, force: true })
  fs.mkdirSync(path.join(ROOT, 'state'), { recursive: true })
  claudeIsIn()
  db.exec("DELETE FROM messages WHERE channel_id = 'dm-assistant'")
})

describe('what’s left to set up', () => {
  it('drops each step once it’s done, and nothing is left at the end', () => {
    expect(setupLeft(here)).toEqual(['notes', 'history', 'job', 'profile', 'dm', 'phone', 'voice', 'calendar'])
    postMessage({ channel: 'dm-assistant', body: 'From the agent', author: 'dm-assistant' })
    expect(setupLeft(here)).toContain('dm') // the agent's own post isn't mine
    postMessage({ channel: 'dm-assistant', body: 'Hi', author: 'me' })
    fs.writeFileSync(history, 'off\n')
    db.exec("INSERT INTO settings (key, value) VALUES ('name', 'Ana')")
    fs.mkdirSync(job, { recursive: true })
    fs.writeFileSync(path.join(job, 'job.toml'), '')
    expect(setupLeft(here)).toEqual(['phone', 'voice', 'calendar'])
    expect(setupSteps(here).done).toEqual(['notes', 'history', 'claude', 'job', 'profile', 'dm'])
    ownDictation()
    expect(setupLeft(here)).toEqual(['phone', 'calendar'])
    at('nocha.tail1234.ts.net')
    expect(setupLeft(here)).toEqual(['phone', 'calendar']) // an address, but no device has opened it
    expect(setupLeft(from('nocha.tail1234.ts.net'))).toEqual(['calendar'])
    process.env.NOCHA_CALENDARS_SECRET = Buffer.from(JSON.stringify([{ id: 'a', name: 'A', url: 'https://x.test/a.ics', color: '#000000' }])).toString('base64url')
    expect(setupLeft(here)).toEqual([])
    delete process.env.NOCHA_CALENDARS_SECRET
  })

  it('asks for the AI’s sign-in from the first page, before it has been looked at', () => {
    db.exec("DELETE FROM settings WHERE key = 'setup_claude'")
    expect(setupLeft(here).slice(0, 4)).toEqual(['notes', 'history', 'claude', 'job'])
  })

  it('has the notes folder done when the install chose it, their history still to choose', () => {
    process.env.NOCHA_NOTES_ON_HOST = '/home/ana/notes'
    try {
      expect(setupSteps(here).done).toContain('notes')
      expect(setupLeft(here)[0]).toBe('history')
    } finally {
      delete process.env.NOCHA_NOTES_ON_HOST
    }
  })

  it('asks for the phone again at a new address', () => {
    at('old.tail1234.ts.net')
    setupLeft(from('old.tail1234.ts.net'))
    expect(deviceSeen()).toBe(true)
    at('nocha.tail1234.ts.net')
    expect(deviceSeen()).toBe(false)
    setupLeft(from('old.tail1234.ts.net'))
    expect(deviceSeen()).toBe(false)
  })
})
