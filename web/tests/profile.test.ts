// Settings → Profile: my name and emoji on my posts.
import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, checkUpdate, cleanSettings } from '#/lib/settings'
import { db } from '#/server/db.server'
import { renameMyPosts } from '#/server/settings.server'
import { postMessage } from '#/server/messages.server'

const setSetting = (key: string, value: string) =>
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value)
const authorOf = (id: number) =>
  db.prepare('SELECT author_name AS name, author_icon AS icon FROM messages WHERE id = ?').get(id) as { name: string; icon: string }

afterEach(() => {
  db.prepare(`DELETE FROM settings WHERE key IN ('name', 'emoji')`).run()
})

describe('profile settings', () => {
  it('default to You and 🙂', () => {
    expect(cleanSettings({})).toMatchObject({ name: 'You', emoji: '🙂' })
    expect(DEFAULT_SETTINGS).toMatchObject({ name: 'You', emoji: '🙂' })
  })
  it('take a name and one emoji, including emoji made of parts', () => {
    expect(checkUpdate({ name: 'Álvaro' })).toEqual({ name: 'Álvaro' })
    for (const e of ['🦊', '🧗🏽‍♂️', '🇨🇱', '⭐️']) expect(checkUpdate({ emoji: e })).toEqual({ emoji: e })
  })
  it('refuse an empty or untrimmed name, a line break, letters or two emoji', () => {
    for (const name of ['', ' x', 'a\nb', 'x'.repeat(41)]) expect(() => checkUpdate({ name })).toThrow()
    for (const emoji of ['', 'A', '1', '🦊🐻', ':)']) expect(() => checkUpdate({ emoji })).toThrow()
    expect(cleanSettings({ name: '', emoji: 'A' })).toMatchObject({ name: 'You', emoji: '🙂' })
  })
})

describe('my posts', () => {
  it('are signed with my name and emoji, and renamed when they change', () => {
    setSetting('name', 'Ana')
    setSetting('emoji', '🦊')
    const mine = postMessage({ channel: 'p-profile', body: 'Hi', author: 'me' })
    const bots = postMessage({ channel: 'p-profile', body: 'Beep' })
    expect(authorOf(mine)).toEqual({ name: 'Ana', icon: '🦊' })

    setSetting('name', 'Ana B')
    setSetting('emoji', '🐻')
    renameMyPosts()
    expect(authorOf(mine)).toEqual({ name: 'Ana B', icon: '🐻' })
    expect(authorOf(bots).name).not.toBe('Ana B')
  })
})
