// Merging two edits made from one version (lib/merge3.ts): a save over a note changed elsewhere.
import { describe, expect, it } from 'vitest'
import { merge3, mergeOrClash, textChanges } from '#/lib/merge3'

const base = '# Day\n- [ ] a\n- [ ] b\n- [ ] c\n\n- 09:00 log\n'

describe('merge3', () => {
  it('keeps one side when the other did nothing, or both did the same', () => {
    expect(merge3(base, base, base + 'x\n')).toBe(base + 'x\n')
    expect(merge3(base, base + 'x\n', base)).toBe(base + 'x\n')
    expect(merge3(base, base + 'x\n', base + 'x\n')).toBe(base + 'x\n')
  })

  it('merges changes to different lines', () => {
    const mine = base.replace('[ ] a', '[x] a') + '- 18:00 mine\n'
    const theirs = base.replace('[ ] c', '[x] c').replace('# Day', '# Day 19')
    expect(merge3(base, mine, theirs)).toBe('# Day 19\n- [x] a\n- [ ] b\n- [x] c\n\n- 09:00 log\n- 18:00 mine\n')
  })

  it('keeps both when both added lines at the same place, theirs first, once if the same', () => {
    expect(merge3(base, base + '- mine\n', base + '- theirs\n')).toBe(base + '- theirs\n- mine\n')
    expect(merge3('a\nc', 'a\nb\nc', 'a\nb\nc\nd')).toBe('a\nb\nc\nd')
  })

  it('keeps an added line next to a line changed by the other', () => {
    expect(merge3('a\nb\nc', 'a\nnew\nb\nc', 'a\nB\nc')).toBe('a\nnew\nB\nc')
  })

  it('takes a deletion and an edit elsewhere', () => {
    expect(merge3('a\nb\nc\nd', 'a\nc\nd', 'a\nb\nc\nD')).toBe('a\nc\nD')
  })

  it('gives up when both changed the same line differently', () => {
    expect(merge3(base, base.replace('[ ] b', '[x] b'), base.replace('[ ] b', '[ ] bb'))).toBeNull()
    expect(merge3('a\nb\nc', 'a\nc', 'a\nB\nc')).toBeNull() // one deleted what the other edited
    expect(merge3('a\nb\nc\nd', 'a\nX\nd', 'a\nb\nnew\nc\nd')).toBeNull() // added inside a changed stretch
  })
})

describe('mergeOrClash', () => {
  it('says which lines clashed', () => {
    expect(mergeOrClash('a\nb\nc', 'a\nB1\nc', 'a\nB2\nc')).toEqual({ clash: { base: ['b'], mine: ['B1'], theirs: ['B2'] } })
    expect(mergeOrClash('a\nb', 'a\nb\nc', 'x\na\nb')).toEqual({ text: 'x\na\nb\nc' })
  })
})

describe('textChanges', () => {
  const apply = (a: string, cs: { from: number; to: number; insert: string }[]) => {
    let out = ''
    let pos = 0
    for (const c of cs) {
      out += a.slice(pos, c.from) + c.insert
      pos = c.to
    }
    return out + a.slice(pos)
  }
  it('changes only the lines that differ, in the old text\'s positions', () => {
    const a = '# Day\n- [ ] a\nmiddle where I type\n- [ ] c\n'
    const b = '# Day 19\n- [ ] a\nmiddle where I type\n- [x] c\n- new\n'
    const cs = textChanges(a, b)
    expect(apply(a, cs)).toBe(b)
    const cursor = a.indexOf('where')
    expect(cs.every((c) => c.to <= cursor || c.from > cursor)).toBe(true) // none touches the cursor's line
  })
  it('handles empty texts and no newline at the end', () => {
    for (const [a, b] of [['', 'x'], ['x', ''], ['a\nb', 'a\nb\nc'], ['a', 'a'], ['a\n', 'b']])
      expect(apply(a, textChanges(a, b))).toBe(b)
  })
})
