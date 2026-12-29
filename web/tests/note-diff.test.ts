// What changed in a note, in words (lib/note-diff.ts).
import { describe, expect, it } from 'vitest'
import { countsOf, diffLines, mentionedIn, readSummary, runSays, wordDiff } from '#/lib/note-diff'

describe('lines', () => {
  it('a reworded line is one change, before and after, under its heading', () => {
    expect(diffLines('## Log\n- we had a nice lunch in Ferrara\n', '## Log\n- we had a very nice lunch in Ferrara\n')).toEqual([
      { under: 'Log', was: '- we had a nice lunch in Ferrara', now: '- we had a very nice lunch in Ferrara' },
    ])
  })
  it('two links to one site aren’t one line reworded', () => {
    const d = diffLines('- [Odermatt wins](https://www.youtube.com/watch?v=a)\n', '- [City beat Newcastle](https://www.youtube.com/watch?v=b)\n')
    expect(d).toHaveLength(2)
  })
  it('a new heading isn’t counted beside its lines', () => {
    expect(countsOf(diffLines('a\n', 'a\n## Ideas\n- b\n'))).toEqual({ added: 1, edited: 0, removed: 0 })
    expect(countsOf(diffLines('a\n', 'a\n## Ideas\n'))).toEqual({ added: 1, edited: 0, removed: 0 })
  })
  it('order and spacing are no change', () => {
    expect(diffLines('a\nb\n', 'b\n\na\n')).toEqual([])
  })
  it('a mention, with its heading new or not', () => {
    expect(mentionedIn(diffLines('Hi\n', 'Hi\n## Mentions\n- [[Daily/2026-12-28]] lunch\n'))).toBe('Daily/2026-12-28')
    expect(mentionedIn(diffLines('', 'About her\n## Mentions\n- [[Daily/2026-12-28]] lunch\n'))).toBeNull()
  })
})

it('marks the changed words and cuts what’s the same', () => {
  const same = 'one two three four five six seven eight nine ten eleven twelve'
  expect(wordDiff(`x ${same}`, `${same} y`)).toEqual({
    was: [{ t: 'x ', hot: true }, { t: 'one two three four …' }],
    now: [{ t: '… nine ten eleven twelve ' }, { t: 'y', hot: true }],
  })
})

describe('in words', () => {
  it('reads the lines kept with changes, older ones too', () => {
    expect(readSummary('new note', 'People/Hampus')).toEqual({ did: 'created', words: 'New person' })
    expect(readSummary('added 1 line under ## Mentions', 'People/Olivia')).toEqual({ did: 'mention', words: 'New mention' })
    expect(readSummary('added 14 lines, removed 10', 'Daily/2026-12-28')).toEqual({ did: 'edited', words: 'Added 14 lines, removed 10' })
    expect(readSummary('reworded 1 line, added 2 under ## Log', 'x')).toEqual({ did: 'edited', words: 'Reworded 1 line, added 2 under Log' })
    expect(readSummary('changed', 'x')).toEqual({ did: 'changed', words: 'Changed' })
  })
  it('a run in a sentence', () => {
    const n = (title: string, did: Parameters<typeof runSays>[0][number]['did']) => ({ title, did })
    expect(runSays([n('Nocha', 'mention'), n('Ferrara', 'created'), n('Hampus', 'created'), n('Marcella', 'created')])).toBe(
      'Created Ferrara, Hampus and Marcella, and added mentions to Nocha',
    )
    expect(runSays(['a', 'b', 'c', 'd', 'e'].map((t) => n(t, 'edited')))).toBe('Edited a, b, c and 2 more')
    expect(runSays([n('a', 'quiet'), n('b', 'quiet')])).toBe('Small formatting changes in 2 notes')
  })
})
