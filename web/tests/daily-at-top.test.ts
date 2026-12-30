// Daily notes at the vault's top, as Obsidian has them until a folder is set.
import { expect, it } from 'vitest'
import { onVault } from './daily-vault'

onVault('', 'YYYY-MM-DD')

it('a post kept as a note in the Journal goes there too, not in Jobs/', async () => {
  const { channelFolder } = await import('#/server/channel-folders.server')
  expect(channelFolder('daily')).toBe('')
})
