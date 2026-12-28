// The quick switcher's ranking and Alt+↑/↓'s channel order (lib/switcher.ts).
import { describe, expect, it } from 'vitest'
import { PLACES, channelHits, panelOrder, rank, score, stepChannel, switchItems } from '#/lib/switcher'

const ch = (id: string, unread = 0, extra: Partial<{ muted: boolean; starred: boolean }> = {}) => ({
  id,
  name: id,
  icon: '#',
  unread,
  muted: false,
  starred: false,
  ...extra,
})

describe('score', () => {
  it('ranks whole, start, word start, inside, then letters in order', () => {
    const s = (t: string) => score('foot', t) ?? -1
    expect(s('foot')).toBeGreaterThan(s('football'))
    expect(s('football')).toBeGreaterThan(s('euro-football'))
    expect(s('euro-football')).toBeGreaterThan(s('eurofootball'))
    expect(s('eurofootball')).toBeGreaterThan(score('fbl', 'football-highlights') ?? -1)
    expect(score('fbh', 'football-highlights')).not.toBeNull()
    expect(score('xyz', 'football')).toBeNull()
  })

  it('ignores case, accents and a leading #', () => {
    expect(score('#CAFE', 'café notes')).not.toBeNull()
  })
})

describe('rank', () => {
  const items = switchItems(
    [ch('football', 2), ch('cycling'), ch('alerts', 1, { muted: true })],
    [{ id: 'Jobs/Football/Training plan', title: 'Training plan', folder: 'Jobs/Football' }],
  )

  it('with nothing typed: unread channels (not muted ones), then places', () => {
    const r = rank(items, '')
    expect(r[0].label).toBe('football')
    expect(r.slice(1).every((i) => i.kind === 'place')).toBe(true)
    expect(r).toHaveLength(1 + Math.min(PLACES.length, 11))
  })

  it('with nothing typed: the notes opened last come between them, without taking the places’ room', () => {
    const r = rank(items, '', 12, ['Gone', 'Jobs/Football/Training plan'])
    expect(r.slice(0, 3).map((i) => i.kind)).toEqual(['channel', 'note', 'place'])
    expect(r.filter((i) => i.kind === 'place')).toHaveLength(Math.min(PLACES.length, 11))
  })

  it('finds channels, places and notes, a note also by its folder', () => {
    expect(rank(items, 'cyc')[0].href).toBe('/channels/cycling')
    expect(rank(items, 'read l')[0].href).toBe('/later')
    expect(rank(items, 'training')[0].href).toBe('/notes/jobs/football/training-plan')
    expect(rank(items, 'football/train').map((i) => i.kind)).toContain('note')
  })

  it('a channel wins a tie with a note of the same name', () => {
    const tie = switchItems([ch('ideas')], [{ id: 'ideas', title: 'ideas', folder: '' }])
    expect(rank(tie, 'ideas')[0].kind).toBe('channel')
  })
})

describe('rank, typed', () => {
  const note = (id: string) => ({ id, title: id.slice(id.lastIndexOf('/') + 1), folder: id.slice(0, Math.max(0, id.lastIndexOf('/'))) })
  const items = switchItems(
    [ch('weekly-recap'), ch('records')],
    [note('Reading/llm-wiki'), note('Work/Redpine'), note('Work/Rest days'), note('Work/Thread notes')],
    PLACES,
    ['Reading', 'Work'],
  )
  const names = (q: string, opened?: string[]) => rank(items, q, 50, opened).map((i) => i.label)

  it('Nocha’s places first, then by how the name fits, then notes only their folder matches', () => {
    const r = names('re')
    expect(r.slice(0, 3).sort()).toEqual(['Read later', 'Recent', 'Reminders'])
    expect(r.slice(3, 8)).toEqual(['records', 'Reading', 'Redpine', 'Rest days', 'weekly-recap'])
    expect(r.indexOf('Thread notes')).toBeGreaterThan(r.indexOf('weekly-recap'))
    expect(r.indexOf('llm-wiki')).toBeGreaterThan(r.indexOf('Thread notes'))
  })

  it('a place with it only inside a word isn’t put first', () => {
    expect(names('re').indexOf('Threads & DMs')).toBeGreaterThan(names('re').indexOf('weekly-recap'))
  })

  it('of notes that fit as well, the one opened last', () => {
    const r = names('re', ['Work/Rest days'])
    expect(r.indexOf('Rest days')).toBeLessThan(r.indexOf('Redpine'))
  })

  it('opens a folder', () => {
    expect(rank(items, 'reading')[0].href).toBe('/folders/reading')
  })
})

describe('channel steps', () => {
  const order = [ch('a'), ch('b', 3), ch('c'), ch('d', 1, { muted: true }), ch('e', 2)]

  it('moves to the next or previous channel, wrapping round', () => {
    expect(stepChannel(order, 'a', 1)?.name).toBe('b')
    expect(stepChannel(order, 'a', -1)?.name).toBe('e')
    expect(stepChannel(order, 'e', 1)?.name).toBe('a')
    expect(stepChannel(order, null, 1)?.name).toBe('a')
    expect(stepChannel(order, null, -1)?.name).toBe('e')
  })

  it('with Shift, only to unread channels that aren’t muted', () => {
    expect(stepChannel(order, 'b', 1, true)?.name).toBe('e')
    expect(stepChannel(order, 'e', 1, true)?.name).toBe('b')
    expect(stepChannel(order, 'c', -1, true)?.name).toBe('b')
    expect(stepChannel([ch('a'), ch('b')], 'a', 1, true)).toBeNull()
  })

  it('follows the side panel: starred first, in star order', () => {
    const cs = [ch('a'), ch('b', 0, { starred: true }), ch('c', 0, { starred: true })]
    const stars = [{ kind: 'channel', ref: 'c' }, { kind: 'note', ref: 'x' }, { kind: 'channel', ref: 'b' }]
    expect(panelOrder(cs, stars).map((c) => c.id)).toEqual(['c', 'b', 'a'])
    // My own sections are above Starred; one in both is once, there.
    expect(panelOrder(cs, stars, [{ id: 1, items: [{ kind: 'channel', ref: 'b' }] }]).map((c) => c.id)).toEqual(['b', 'c', 'a'])
    // In another order: Channels (-1) on top, then Starred (0), then mine.
    const more = [...cs, ch('d')]
    expect(panelOrder(more, stars, [{ id: 1, items: [{ kind: 'channel', ref: 'b' }] }], [-1, 0, 1]).map((c) => c.id)).toEqual(['a', 'd', 'c', 'b'])
  })
})

describe('channels in Search', () => {
  const all = [ch('football'), ch('euro-football'), ch('cycling'), { ...ch('dm-tutor'), dm: { label: 'Tutor', icon: '🎓' } }]
  const hits = (q: string) => channelHits(all, q).map((c) => c.id)
  it('finds them by name, best first, with or without the #', () => {
    expect(hits('foot')).toEqual(['football', 'euro-football'])
    expect(hits('#euro football')).toEqual(['euro-football'])
    expect(hits('tutor')).toEqual(['dm-tutor'])
  })
  it('not from letters here and there, nor in a search with filters', () => {
    expect(hits('fbl')).toEqual([])
    expect(hits('football in:#cycling')).toEqual([])
    expect(hits(' ')).toEqual([])
  })
})
