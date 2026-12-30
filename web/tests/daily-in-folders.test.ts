// Daily notes sorted in folders by year and month (Obsidian's 'YYYY/MM/YYYY-MM-DD').
import fs from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'
import { onVault, put } from './daily-vault'

const { journal, sync } = onVault('My Days', 'YYYY/MM/YYYY-MM-DD')

it('goes on in a day that’s in another folder in there, and shows it', async () => {
  put('My Days/Old/2026-11-30', 'put away')
  await sync()
  const { ensureDaily } = await import('#/server/periodic.server')
  expect(ensureDaily(new Date(2026, 10, 30))).toBe('My Days/Old/2026-11-30')
  expect((await journal()).messages.map((m) => m.noteId)).toContain('My Days/Old/2026-11-30')
})

it('nocha.toml keeps a choice, the rest of it as it was, and never one that can’t be used', async () => {
  const { chooseDaily, withFolders } = await import('#/server/notes-place.server')
  const toml = path.join(process.env.NOCHA_HOME!, 'nocha.toml')
  const text = 'hosts = ["a"]\n\n[folders]\n# mine\njobs = "Work"\ndaily = "X"\n\n[voice]\nprice_per_hour = 1\n'
  expect(withFolders(text, { daily: 'Y', daily_format: 'DD-MM-YYYY' })).toBe(
    'hosts = ["a"]\n\n[folders]\ndaily_format = "DD-MM-YYYY"\n# mine\njobs = "Work"\ndaily = "Y"\n\n[voice]\nprice_per_hour = 1\n',
  )
  expect(withFolders('', { daily: '' })).toBe('[folders]\ndaily = ""\n')
  fs.writeFileSync(toml, text)
  let restarts = 0
  for (const [folder, format] of [['../out', 'YYYY-MM-DD'], ['Log', 'YYYY-MM'], ['.hidden', 'YYYY-MM-DD']])
    expect(() => chooseDaily(folder, format, () => restarts++)).toThrow(/can’t name daily notes so/)
  expect([fs.readFileSync(toml, 'utf8'), restarts]).toEqual([text, 0])
  expect(chooseDaily('My Days', 'YYYY/MM/YYYY-MM-DD', () => restarts++)).toEqual({ restarting: false })
  expect(chooseDaily('/', 'DD-MM-YYYY', () => restarts++)).toEqual({ restarting: true })
  expect(fs.readFileSync(toml, 'utf8')).toContain('daily = ""')
  expect(restarts).toBe(1)
})
