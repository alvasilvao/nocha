import { expect, it } from 'vitest'
import { insertTemplate, mergeProperties } from '#/lib/insert-template'

/** `|`: the cursor. */
const put = (note: string, template: string) => {
  const at = note.indexOf('|')
  const { changes, cursor } = insertTemplate(note.replace('|', ''), at, template)
  let text = note.replace('|', '')
  for (const c of [...changes].reverse()) text = text.slice(0, c.from) + c.insert + text.slice(c.to)
  return text.slice(0, cursor) + '|' + text.slice(cursor)
}

it('goes where the cursor is, which ends after it', () => {
  expect(put('|', '## Plan\n- \n')).toBe('## Plan\n- |')
  expect(put('before\n|\nafter', '## Plan\n')).toBe('before\n## Plan|\nafter')
  expect(put('a |b', 'x\n')).toBe('a x\n|b')
})

it('its properties go on top, or among the note’s', () => {
  expect(put('text |', '---\nstatus: open\n---\nmore')).toBe('---\nstatus: open\n---\ntext more|')
  expect(put('|', '---\nstatus: open\n---\nmore')).toBe('---\nstatus: open\n---\nmore|')
  expect(put('---\nstatus: done\n---\ntext |', '---\nstatus: open\nwho: Ana\n---\nmore')).toBe('---\nstatus: done\nwho: Ana\n---\ntext more|')
  expect(put('---\nstatus: done\n---\n|', '---\nstatus: open\n---\nmore')).toBe('---\nstatus: done\n---\nmore|')
})

it('keeps what the note has, fills what it left empty, and adds to its tags and aliases', () => {
  expect(mergeProperties('tags: [a, "b, c"]\nwho:\nkeep:   as is # so', 'tags:\n  - A\n  - d\nwho: Ana\nkeep: other')).toBe('tags:\n  - a\n  - "b, c"\n  - d\nwho: Ana\nkeep:   as is # so')
  expect(mergeProperties('aliases:\n  - one', 'aliases: two')).toBe('aliases:\n  - one\n  - two')
  const same = 'tags: [a]\n\n# mine\nx: 1'
  expect(mergeProperties(same, 'tags: a\nx: 2')).toBe(same)
})
