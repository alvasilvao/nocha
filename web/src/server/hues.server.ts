// Channel avatar tints (lib/avatar-hue.ts): a channel made since the last call gets its hue here, the
// middle of the widest gap left, so channels stay apart. Called with the sidebar (every page load),
// which covers every way a channel is made (posts, feed folders, the agent) without each knowing.
import { freeHue } from '#/lib/avatar-hue'
import { stmt } from './db.server'

export function fillHues() {
  const missing = stmt('SELECT id FROM channels WHERE hue IS NULL ORDER BY created_at, rowid', true).all() as string[]
  if (!missing.length) return
  const taken = stmt('SELECT hue FROM channels WHERE hue IS NOT NULL', true).all() as number[]
  for (const id of missing) {
    const hue = freeHue(taken)
    stmt('UPDATE channels SET hue = ? WHERE id = ? AND hue IS NULL').run(hue, id)
    taken.push(hue)
  }
}
