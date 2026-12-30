import { expect, it } from 'vitest'
import { badKey, fieldsChange, fieldsOf, withFields } from '#/lib/edit-properties'
import type { Field, Value } from '#/lib/edit-properties'
import { aliasesOf, properties } from '#/lib/properties'

const NOTE = `# about this one
status: open
who: "[[Ana]] and: more"   
due: 2026-12-31
done: false
tags: [work, "a, b"]   
aliases:
    - Kate
    - 'It''s'

# mine
nested:
  a: 1
long: |
  two
  lines
said: yes # really
empty:
url: https://example.com/a#b`

const set = (note: string, values: Record<string, Value>) => withFields(note, fieldsOf(note).map((f) => (f.key in values ? { ...f, value: values[f.key] } : f)))

it('reads each kind, and leaves what it can’t', () => {
  expect(fieldsOf(NOTE).map((f) => [f.key, f.kind, f.kind === 'raw' ? '' : f.value])).toEqual([
    ['status', 'text', 'open'],
    ['who', 'text', '[[Ana]] and: more'],
    ['due', 'date', '2026-12-31'],
    ['done', 'check', false],
    ['tags', 'list', ['work', 'a, b']],
    ['aliases', 'list', ['Kate', 'It\'s']],
    ['nested', 'raw', ''],
    ['long', 'raw', ''],
    ['said', 'raw', ''],
    ['empty', 'text', ''],
    ['url', 'text', 'https://example.com/a#b'],
  ])
  expect(fieldsOf('tags: a, b c').map((f) => f.value)).toEqual([['a', 'b', 'c']])
  for (const odd of ['a: {b: 1}', 'a: [b, [c]]', 'a: [b, c', 'a: *x', 'a: "b', 'a: b: c', 'a:\n  - b\n  - c: d', 'a:\n  - b\n  # why\n  - c', 'a: b\n  c'])
    expect(fieldsOf(odd)[0].kind, odd).toBe('raw')
})

it('writes only what changed: every other line stays as it was', () => {
  expect(withFields(NOTE, fieldsOf(NOTE))).toBe(NOTE)
  expect(set(NOTE, { status: 'done' })).toBe(NOTE.replace('status: open', 'status: done'))
  expect(set(NOTE, { done: true, due: '2027-01-02' })).toBe(NOTE.replace('done: false', 'done: true').replace('2026-12-31', '2027-01-02'))
  expect(set(NOTE, { tags: ['work', 'c'] })).toBe(NOTE.replace('tags: [work, "a, b"]   ', 'tags: [work, c]'))
  expect(set(NOTE, { aliases: ['Kate', 'Cathy'] })).toBe(NOTE.replace("    - 'It''s'", '    - Cathy'))
  expect(set(NOTE, { aliases: [] })).toContain('aliases: []\n\n# mine')
})

it('takes one out, and adds one last', () => {
  const fields = fieldsOf(NOTE)
  expect(withFields(NOTE, fields.filter((f) => f.key !== 'nested'))).toBe(NOTE.replace('nested:\n  a: 1\n', ''))
  const more: Field[] = [...fields, { from: null, key: ' rating ', kind: 'text', value: '5' }, { from: null, key: 'with', kind: 'list', value: ['[[Ana]]', 'Bo'] }]
  expect(withFields(NOTE, more)).toBe(`${NOTE}\nrating: 5\nwith:\n  - "[[Ana]]"\n  - Bo`)
})

it('any words come back as they were typed', () => {
  for (const v of ['a: b', '[[Ana]]', '#x', '- x', 'true', 'No', '"said"', `it's "so"`, 'back\\slash', ' ', 'ends:', '*a*', '{x}', 'a #b', '@x', "'", '~', 'a, b', '😀', '5', '2026-12-30 14:00', 'https://a.com/?b=c&d']) {
    expect(fieldsOf(set('x: 1', { x: v }))[0].value, v).toBe(v)
    for (const list of ['tags: [q]', 'l:\n  - q', 'aliases: [q]']) expect(fieldsOf(withFields(list, [{ ...fieldsOf(list)[0], value: [v, 'z'] }]))[0].value, `${list} ${v}`).toEqual([v, 'z'])
  }
  // The rest of Nocha reads what's written.
  expect(aliasesOf(`---\n${withFields('aliases: [q]', [{ ...fieldsOf('aliases: [q]')[0], value: ['Smith, Kate', 'K: 2'] }])}\n---\n`)).toEqual(['Smith, Kate', 'K: 2'])
  expect(properties(['x: "[[Ana]]"'])[0].values).toEqual(['[[Ana]]'])
})

it('the note’s text: its first property, its last, and nothing changed', () => {
  const one: Field = { from: null, key: 'a', kind: 'text', value: 'b' }
  expect(fieldsChange('Text', [one])).toEqual({ from: 0, to: 0, insert: '---\na: b\n---\n' })
  expect(fieldsChange('---\na: b\n---\nText', [])).toEqual({ from: 0, to: 13, insert: '' })
  expect(fieldsChange('---\na: b\n---\nText', fieldsOf('a: b'))).toBeNull()
  expect(fieldsChange('Text', [])).toBeNull()
})

it('names that can’t be', () => {
  const f = (key: string): Field => ({ from: null, key, kind: 'text', value: '' })
  expect(badKey([f('a'), f('with who')])).toBeNull()
  for (const no of ['', 'a: b', '#a', '- a', '"a']) expect(badKey([f(no)]), no).not.toBeNull()
  expect(badKey([{ ...f('Tags'), from: 0 }, f('tags')])).toContain('twice')
})
