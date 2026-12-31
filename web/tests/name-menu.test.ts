// The names offered while a link is typed in a reply (lib/name-menu.ts).
import { expect, it } from 'vitest'
import { nameMenu } from '#/lib/name-menu'

const places = [
  { name: 'football', channel: true }, { name: 'world-news', channel: true },
  { name: '/projects', channel: false }, { name: '/projects/cinema', channel: false }, { name: '/trips', channel: false },
]
const note = (id: string) => ({ id, title: id.split('/').pop()!, folder: id.includes('/') ? id.slice(0, id.lastIndexOf('/')) : '' })
const tree = { notes: ['Shopping list', 'Trips/Plan', 'Work/Plan'].map(note) }
const menu = (text: string, cursor = text.length) => nameMenu(text, cursor, places, tree)
const writes = (text: string) => menu(text)?.rows.map((r) => r.write)

it('~ offers channels, / folders and [[ notes, by any part of the name', () => {
  expect(writes('see ~foo')).toEqual(['~football'])
  expect(writes('(~news')).toEqual(['~world-news'])
  expect(writes('/pro')).toEqual(['/projects', '/projects/cinema'])
  expect(writes('in /cin')).toEqual(['/projects/cinema'])
  expect(writes('buy it: [[shop')).toEqual(['[[Shopping list]]'])
})

it('a name two notes share is written with its folder', () => {
  expect(writes('[[plan')).toEqual(['[[Trips/Plan]]', '[[Work/Plan]]'])
})

it('says where it starts, also in the middle of a text', () => {
  expect(menu('in /cin and on', 7)).toMatchObject({ from: 3 })
  expect(menu('a [[shop b', 8)).toMatchObject({ from: 2 })
})

it('nothing for a bare sign, a whole name, another path, a word or an address', () => {
  for (const t of ['~', '/', '[[', '~football', '/trips', '/etc', '/jects', 'and/pro', 'https://a.com/pro', '[[Shopping list]] ', '~foo ']) expect(menu(t), t).toBeNull()
})

it('offers only projects after /: and keeps / for folders', () => {
  const all = [...places, { name: '/:projects', channel: false, project: 'My projects' }]
  expect(nameMenu('/:', 2, all, tree)).toEqual({ from: 0, rows: [{ label: '/:projects', what: 'Project · My projects', write: '/:projects' }] })
  expect(nameMenu('See /:pro', 9, all, tree)?.from).toBe(4)
  expect(nameMenu('/pro', 4, all, tree)).toEqual(menu('/pro'))
  expect(nameMenu('/:projects', 10, all, tree)).toBeNull()
  expect(nameMenu('https://x/:pro', 14, all, tree)).toBeNull()
})
