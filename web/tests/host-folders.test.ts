// Settings → Notes' picker over the computer's folders: what Nocha writes for the updater, and reads back
// (server/notes-place.server.ts; the updater's side is lib/folders.py, tests/test_folders.py).
import fs from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { browseHost, chooseHost, hostPicker, hostSwitch } from '#/server/notes-place.server'
import { UPDATE_DIR } from '#/server/update.server'

const put = (file: string, body: string) => {
  fs.mkdirSync(UPDATE_DIR, { recursive: true })
  fs.writeFileSync(path.join(UPDATE_DIR, file), body)
}
const alive = () => put('folders.alive', String(Math.floor(Date.now() / 1000)))

beforeEach(() => {
  fs.rmSync(UPDATE_DIR, { recursive: true, force: true })
  vi.stubEnv('NOCHA_NOTES_ON_HOST', '/home/you/notes')
  return () => void vi.unstubAllEnvs()
})

describe('the computer’s folders', () => {
  it('are offered only in Docker with the updater there', async () => {
    expect(hostPicker()).toBe(false)
    await expect(browseHost()).rejects.toThrow('updater')
    alive()
    expect(hostPicker()).toBe(true)
    vi.stubEnv('NOCHA_NOTES_ON_HOST', '')
    expect(hostPicker()).toBe(false)
  })

  it('come back as the answer to this request, not an older one', async () => {
    alive()
    put('folders.json', JSON.stringify({ id: 'old', folders: [] }))
    const asking = browseHost('/home/you')
    const asked = JSON.parse(fs.readFileSync(path.join(UPDATE_DIR, 'browse'), 'utf8')) as { id: string; path: string }
    expect(asked.path).toBe('/home/you')
    put('folders.json', JSON.stringify({ id: asked.id, path: '/home/you', folders: [] }))
    expect((await asking).path).toBe('/home/you')
  })

  it('sends switches only to the management volume when configured', () => {
    alive()
    const inbox = fs.mkdtempSync(path.join(UPDATE_DIR, 'volume-'))
    vi.stubEnv('NOCHA_REQUESTS', inbox)
    chooseHost('/home/you/vault')
    expect(fs.existsSync(path.join(UPDATE_DIR, 'notes'))).toBe(false)
    expect(JSON.parse(fs.readFileSync(path.join(inbox, 'notes'), 'utf8'))).toEqual({ path: '/home/you/vault' })
  })

  it('asks to use one, and says why when it couldn’t', () => {
    alive()
    put('notes.run', 'state=failed\nat=1\nproblem=old\n')
    chooseHost('/home/you/Vault')
    expect(hostSwitch().failed).toBeNull()
    expect(JSON.parse(fs.readFileSync(path.join(UPDATE_DIR, 'notes'), 'utf8'))).toEqual({ path: '/home/you/Vault' })
    put('notes.run', 'state=failed\nat=2\nproblem=Not a place notes can go\n')
    expect(hostSwitch().failed).toBe('Not a place notes can go')
  })
})
