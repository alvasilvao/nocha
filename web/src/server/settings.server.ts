// The settings chosen in Settings (lib/settings.ts), kept in the database. Server only.
import { db, stmt } from './db.server'
import { renameMyPosts } from './me.server'
import { cleanSettings } from '#/lib/settings'
import type { Settings } from '#/lib/settings'

export function readSettings(): Settings {
  const rows = stmt('SELECT key, value FROM settings').all() as { key: string; value: string }[]
  return cleanSettings(Object.fromEntries(rows.map((r) => [r.key, r.value])))
}

/** Saves these; a new name or avatar goes on my earlier posts too. */
export function saveSettings(update: Partial<Settings>) {
  const put = stmt(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  )
  db.transaction(() => {
    for (const [k, v] of Object.entries(update)) put.run(k, v)
    if (update.name !== undefined || update.emoji !== undefined) renameMyPosts()
  })()
}
