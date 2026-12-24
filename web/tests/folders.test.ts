// nocha.toml's [folders]: the daily notes, jobs' channels and the DMs in folders of my choosing.
// Set before the server modules load, as an install's nocha.toml would be.
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

fs.mkdirSync(process.env.NOCHA_HOME!, { recursive: true })
fs.writeFileSync(
  path.join(process.env.NOCHA_HOME!, 'nocha.toml'),
  '[folders]\ndaily = "Journal/Days"\ndaily_template = "Meta/Day"\njobs = "Bots"\ndms = "Talk"\n',
)

const { folders } = await import('#/server/paths.server')
const { ensureDaily } = await import('#/server/periodic.server')
const { channelFolder } = await import('#/server/channel-folders.server')
const { ensureAgentChannel } = await import('#/server/agent.server')
const { isChannelFolder, refresh } = await import('#/server/notes.server')
const { stmt } = await import('#/server/db.server')
const { vault, read } = await import('./helpers')
const { ymd } = await import('#/lib/dates')

describe('folders from nocha.toml', () => {
  it('reads them through bin/nocha-config', () => {
    expect(folders()).toEqual({ daily: 'Journal/Days', dailyTemplate: 'Meta/Day', jobs: 'Bots', dms: 'Talk', attachments: 'Attachments', reading: 'Reading' })
  })

  it('makes daily notes in the daily folder, from its template, and the Journal is that folder', () => {
    vault({ 'Meta/Day': '## Log\n' })
    ensureDaily(new Date())
    refresh({ force: true })
    expect(read(`Journal/Days/${ymd(new Date())}`)).toContain('## Log')
    expect(isChannelFolder('Journal/Days')).toBe(true)
    expect(stmt("SELECT folder FROM channels WHERE id = 'daily'", true).get()).toBe('Journal/Days')
  })

  it("gives a job's channel a folder in the jobs folder, and the default agent's DM one in the DMs' folder", () => {
    stmt("INSERT INTO channels (id, name, icon, label, created_at) VALUES ('weather', 'weather', '🌦', 'Weather', 0)").run()
    expect(channelFolder('weather')).toBe('Bots/Weather')
    expect(ensureAgentChannel()).toBe('Talk/Assistant')
  })
})
