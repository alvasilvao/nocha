import { beforeEach, expect, it } from 'vitest'
import { linkedLine, namesPattern, namesToFind, unlinkedIn } from '#/lib/unlinked'
import { backlinksOf } from '#/server/notes.server'
import { linkMention, unlinkMention, unlinkedMentions } from '#/server/unlinked.server'
import { read, vault } from './helpers'

const said = (body: string, ...names: string[]) => unlinkedIn(body, namesPattern(names)).map((f) => f.at.map((a) => f.raw.slice(a.from, a.to)).join())

beforeEach(() =>
  vault({
    'People/Catherine': '---\naliases: [Kate, K]\n---\nCatherine herself',
    'Garden': '---\nwith: Kate\n---\nplanted\nwith kate and [[Catherine]]\n- [ ] ask Catherine 📅 2026-12-30',
    'Linked': 'only [[Catherine|Kate]] and `Kate`',
    'Archive/Old': 'Kate',
    'Templates/T': 'Kate',
  }),
)

it('names worth looking for', () => {
  expect(namesToFind('Catherine', ['Kate', 'kate', 'K', 'a|b'])).toEqual(['Catherine', 'kate'])
  for (const no of ['2026-12-30', 'Al', '2026-W53', '42']) expect(namesToFind(no, []), no).toEqual([])
})

it('whole words, whatever their case; the longest name', () => {
  expect(said('Kate, KATE’s and (kate) but not skate, Kate1 or kate_', 'Kate')).toEqual(['Kate,KATE,kate'])
  expect(said('Kate Bush', 'Kate Bush', 'Kate')).toEqual(['Kate Bush'])
  expect(said('Tour (2026) and C++', 'Tour (2026)', 'C++')).toEqual(['Tour (2026),C++'])
  expect(said('Zoë and José', 'José', 'Zoë')).toEqual(['Zoë,José'])
})

it('not where a link would break something', () => {
  for (const no of ['[[Kate]]', '[[x|Kate]]', '![[Kate.png]]', '[Kate](https://a.com)', '[a](/kate)', 'https://a.com/kate', '`Kate`', '```\nKate\n```', '#kate', '#a/kate', '~kate', '/people/kate', 'kate@example.com', 'a[^kate]', 'line ^kate', '<b kate>', '---\nwho: Kate\n---\n'])
    expect(said(no, 'Kate'), no).toEqual([])
  expect(said('a/b Kate #x', 'Kate')).toEqual(['Kate'])
})

it('a link says what was said; not one with a | in a table', () => {
  const link = (body: string) => linkedLine(unlinkedIn(body, namesPattern(['Catherine', 'Kate']))[0], 'Catherine')
  expect(link('Catherine and kate')).toBe('[[Catherine]] and [[Catherine|kate]]')
  expect(link('| Catherine | x |')).toBe('| [[Catherine]] | x |')
  expect(link('| Kate | x |')).toBeNull()
})

it('lists the lines that say it, and links one, and back', () => {
  const { notes, more } = unlinkedMentions('People/Catherine')
  expect([notes.map((n) => n.id), more]).toEqual([['Garden'], false])
  expect(notes[0].lines.map((l) => [l.line, l.before, l.name, l.after, l.can])).toEqual([
    [4, 'with ', 'kate', ' and Catherine', true],
    [5, 'ask ', 'Catherine', ' 📅 2026-12-30', true],
  ])
  const before = read('Garden')
  const [first] = notes[0].lines
  const done = linkMention('People/Catherine', 'Garden', first.line, first.raw)
  expect(read('Garden')).toBe(before!.replace('with kate', 'with [[Catherine|kate]]'))
  expect(unlinkedMentions('People/Catherine').notes[0].lines).toHaveLength(1)
  expect(backlinksOf('People/Catherine').map((b) => b.id)).toContain('Garden')
  unlinkMention('Garden', done.line, done.now, first.raw)
  expect(read('Garden')).toBe(before)
})

it('finds a line that moved, and never writes over one that changed', () => {
  const [, l] = unlinkedMentions('People/Catherine').notes[0].lines
  vault({ 'People/Catherine': 'x', Garden: `new first\n${l.raw}\nend` })
  linkMention('People/Catherine', 'Garden', l.line, l.raw)
  expect(read('Garden')).toBe('new first\n- [ ] ask [[Catherine]] 📅 2026-12-30\nend')
  expect(() => linkMention('People/Catherine', 'Garden', l.line, l.raw)).toThrow('changed')
  vault({ 'People/Catherine': 'x', Garden: `a\n${l.raw}\n${l.raw}` })
  expect(() => linkMention('People/Catherine', 'Garden', 9, l.raw)).toThrow('changed')
})

it('two notes by the same name: linked by its path', () => {
  vault({ 'A/Sam': '', 'B/Sam': '', Note: 'saw Sam' })
  const [l] = unlinkedMentions('B/Sam').notes[0].lines
  linkMention('B/Sam', 'Note', l.line, l.raw)
  expect(read('Note')).toBe('saw [[B/Sam|Sam]]')
})

it('takes no longer on a long text', () => {
  for (const bit of ['[', '[[', '<a ', 'kate@', '`', '[^', '![a](', 'www.', ' ^a', 'a'.repeat(50)]) {
    const started = performance.now()
    said(bit.repeat(30_000 / bit.length), 'Kate')
    expect(performance.now() - started, bit).toBeLessThan(2000)
  }
})
