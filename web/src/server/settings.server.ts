// The settings table, read and written only here (and by db.server.ts's own migrations): the settings chosen in
// Settings (lib/settings.ts), my name and avatar on my posts among them, and single values Nocha keeps for
// itself (stored, store). Server only.
import { db, stmt } from './db.server'
import { cleanSettings } from '#/lib/settings'
import type { Settings } from '#/lib/settings'

/** The name in the install's .env (setup asked for it until 2026-12-26, compose.yml passes it), until one is saved here. */
export const givenName = () => process.env.NOCHA_NAME?.trim() || undefined

export function readSettings(): Settings {
  const rows = stmt('SELECT key, value FROM settings').all() as { key: string; value: string }[]
  return cleanSettings({ name: givenName(), ...Object.fromEntries(rows.map((r) => [r.key, r.value])) })
}

/** Saves these; a new name or avatar goes on my earlier posts too. */
export function saveSettings(update: Partial<Settings>) {
  db.transaction(() => {
    for (const [k, v] of Object.entries(update)) store(k, v)
    if (update.name !== undefined || update.emoji !== undefined) renameMyPosts()
  })()
}

/** Me on my posts (author 'me'): the name and avatar chosen in Settings → Profile. */
export function myIdentity(): Pick<Settings, 'name' | 'emoji'> {
  const { name, emoji } = readSettings()
  return { name, emoji }
}

/** My posts show my current name and avatar, old ones too (as channel bots' do). */
export function renameMyPosts() {
  const me = myIdentity()
  stmt(`UPDATE messages SET author_name = ?, author_icon = ? WHERE author = 'me'`).run(me.name, me.emoji)
}

// ── Single values ────────────────────────────────────────────────────────────────────────

/** A value Nocha keeps, undefined if there's none. */
export const stored = (key: string) => stmt('SELECT value FROM settings WHERE key = ?', true).get(key) as string | undefined

export function store(key: string, value: string) {
  stmt('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value)
}

/** Kept the first time only: a value that's there stays. */
export function storeOnce(key: string, value: string) {
  stmt('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').run(key, value)
}
