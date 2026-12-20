// Me on my posts (author 'me'): the name and avatar chosen in Settings → Profile. Server only.
import { stmt } from './db.server'
import { cleanSettings } from '#/lib/settings'
import type { Settings } from '#/lib/settings'

export function myIdentity(): Pick<Settings, 'name' | 'emoji'> {
  const rows = stmt(`SELECT key, value FROM settings WHERE key IN ('name', 'emoji')`).all() as { key: string; value: string }[]
  const { name, emoji } = cleanSettings(Object.fromEntries(rows.map((r) => [r.key, r.value])))
  return { name, emoji }
}

/** My posts show my current name and avatar, old ones too (as channel bots' do). */
export function renameMyPosts() {
  const me = myIdentity()
  stmt(`UPDATE messages SET author_name = ?, author_icon = ? WHERE author = 'me'`).run(me.name, me.emoji)
}
