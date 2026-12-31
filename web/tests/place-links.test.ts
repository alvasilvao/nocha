// ~channels and /folders in a text (lib/place-links.ts): found, drawn as links, and following a folder that moves.
import fs from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { folderName, placeFinder, placesIn, retargetPlaces } from '#/lib/place-links'
import { parseSearch } from '#/lib/search-query'
import { stmt } from '#/server/db.server'
import { setChannel } from '#/server/channel-folders.server'
import { renderMarkdown } from '#/server/markdown.server'
import { NOTES_DIR, refresh } from '#/server/notes.server'
import { moveFolderTo } from '#/server/note-actions.server'
import { todoHtml } from '#/server/todos.server'
import { read, vault } from './helpers'

const find = placeFinder({
  channels: ['football', 'world-news', 'journal', 'dm-tutor', 'alerts'],
  folders: ['Football', 'Jobs', 'Jobs/Football', 'Jobs/World news', 'Projects', 'Projects/Balcony garden', 'Trips, 2026', 'Año'],
  marked: [{ folder: 'Jobs/Football', name: 'football' }, { folder: 'Jobs/World news', name: 'world-news' }],
})
const names = (text: string) => placesIn(text, find).map((p) => p.name)

describe('finding them', () => {
  it('a channel by its name, a folder by its path; a channel’s folder is the channel', () => {
    expect(find('football')).toEqual({ channel: 'football', folder: 'Jobs/Football', byPath: false })
    expect(find('jobs/football')).toMatchObject({ channel: 'football', byPath: true })
    expect(find('alerts')).toEqual({ channel: 'alerts', folder: undefined, byPath: false })
    expect(find('Projects/Balcony-garden')).toMatchObject({ channel: undefined, folder: 'Projects/Balcony garden' })
    expect([find('balcony-garden'), find('dm-tutor'), find('5')]).toEqual([null, null, null])
  })

  it('at a line’s start or after a space or (, without what ends the sentence', () => {
    expect(names('~football, (~world-news). See ~football’s and ~alerts!\n~año')).toEqual(['football', 'world-news', 'football', 'alerts', 'año'])
    expect(names('in ~trips,-2026, then ~projects/')).toEqual(['trips,-2026', 'projects'])
  })

  it('not in a word, code, a link, a strikethrough, nor what names nothing', () => {
    expect(names('a~football ~5 km `~football` [[a ~football]] [x ~football](/y) ~~football~~ ~football~ ~footballs ~nope')).toEqual([])
  })

  it('what to write for a folder, unless its name can’t be in one', () => {
    expect(['Projects/Balcony garden', 'A (b)', 'Q&A', 'Etc.'].map(folderName)).toEqual(['projects/balcony-garden', null, 'q&a', null])
  })

  it('a / is only ever a folder, by its path; a ~ still finds one', () => {
    expect(names('/projects/balcony-garden, (/trips,-2026). /año/ and ~projects')).toEqual(['/projects/balcony-garden', '/trips,-2026', '/año', 'projects'])
    // The folder, not the channel of that name; a channel's folder opens as the channel.
    expect(find('/football')).toEqual({ channel: undefined, folder: 'Football', byPath: true })
    expect(find('/jobs/football')).toMatchObject({ channel: 'football' })
    expect([find('/alerts'), find('/world-news')]).toEqual([null, null])
  })

  it('not a path, an address, a date or a fraction', () => {
    expect(names('/etc/jobs /projects/nope and/jobs https://a.com/jobs 1/2 `/jobs` [x](/jobs) [[/jobs]] //jobs / jobs')).toEqual([])
  })

  it('a search takes a channel with ~, or # as before', () => {
    expect(['in:~football', 'in:#football', 'in:football'].map((q) => parseSearch(q).in)).toEqual(['football', 'football', 'football'])
  })
})

it('a moved folder’s links follow it; a channel’s name and the rest stay', () => {
  const text = 'In ~jobs/football and ~football, not `~jobs/football` or ~projects.\n~jobs/world-news'
  expect(retargetPlaces(text, find, 'Jobs/Football', 'Sport/The football')).toBe('In ~sport/the-football and ~football, not `~jobs/football` or ~projects.\n~jobs/world-news')
  expect(retargetPlaces(text, find, 'Jobs', 'Bots')).toBe('In ~bots/football and ~football, not `~jobs/football` or ~projects.\n~bots/world-news')
})

it('a moved folder’s links keep the sign they were written with', () => {
  expect(retargetPlaces('/projects/balcony-garden, ~projects/balcony-garden and `/projects`', find, 'Projects', 'Work')).toBe('/work/balcony-garden, ~work/balcony-garden and `/projects`')
})

describe('in the vault', () => {
  beforeEach(() => {
    stmt("DELETE FROM channels WHERE id = 'folder:x'").run()
    vault({ 'Trips/Oslo trip/Plan': 'x', 'Sky/Moon': 'y', Home: 'See ~trips/oslo-trip and ~trips.\n\n- [ ] pack ~trips/oslo-trip\n' })
    setChannel('Sky', true)
  })

  it('drawn as links in posts and to-dos', () => {
    expect(renderMarkdown('up in ~sky as posts')).toContain('<a href="/channels/sky" class="place-link" data-place="sky">~sky</a> as posts')
    expect(renderMarkdown('~trips/oslo-trip')).toContain('href="/folders/trips/oslo-trip"')
    expect(todoHtml('pack ~trips')).toContain('class="place-link"')
    expect(renderMarkdown('~~sky~~ [~sky](https://e.com) ~5 km `~sky`')).not.toContain('place-link')
    // Two on a line aren't a strikethrough.
    expect(renderMarkdown('~sky and ~trips')).not.toContain('<del>')
  })

  it('a /folder is drawn as a link too, and one made later is from then on', () => {
    expect(renderMarkdown('see /trips/oslo-trip.')).toContain('<a href="/folders/trips/oslo-trip" class="place-link" data-place="/trips/oslo-trip">/trips/oslo-trip</a>.')
    expect(renderMarkdown('**/trips**')).toContain('place-link')
    expect(todoHtml('pack /trips')).toContain('class="place-link"')
    expect(renderMarkdown('/etc `/trips` [/trips](https://e.com) https://e.com/trips')).not.toContain('place-link')
    expect(renderMarkdown('**/garden**')).not.toContain('place-link')
    vault({ 'Garden/Beds': 'x' })
    expect(renderMarkdown('**/garden**')).toContain('place-link')
  })

  it('shows what it is, not how it was written', () => {
    expect(renderMarkdown('/sky')).toContain('<a href="/channels/sky" class="place-link" data-place="sky">~sky</a>')
    expect(renderMarkdown('~trips/oslo-trip')).toContain('data-place="/trips/oslo-trip">/trips/oslo-trip</a>')
  })

  it('a channel made later is a link from then on', () => {
    expect(renderMarkdown('see ~later-one')).not.toContain('place-link')
    stmt("INSERT INTO channels (id, name, icon, label, created_at) VALUES ('folder:x', 'later-one', '', 'Later', 0)").run()
    expect(renderMarkdown('see ~later-one')).toContain('place-link')
  })

  it('moving a folder updates the notes that link to it', async () => {
    expect((await moveFolderTo('Trips/Oslo trip', 'Trips/Oslo in May')).linksUpdated).toBe(1)
    expect(read('Home')).toBe('See ~trips/oslo-in-may and ~trips.\n\n- [ ] pack ~trips/oslo-in-may\n')
    expect((await moveFolderTo('Trips', 'Travel')).linksUpdated).toBe(1)
    expect(read('Home')).toBe('See ~travel/oslo-in-may and ~travel.\n\n- [ ] pack ~travel/oslo-in-may\n')
    refresh({ force: true })
    expect(fs.existsSync(path.join(NOTES_DIR, 'Travel/Oslo in May/Plan.md'))).toBe(true)
  })
})
