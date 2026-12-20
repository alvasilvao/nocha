import { describe, expect, it } from 'vitest'
import { doneTarget, isEmptyItem } from '#/lib/task-lines'

const note = `## To do
- [x] Call the bank
- [ ] Book flights
- [ ] Pack
- [x] Pay rent

Some text`.split('\n')

describe('ticked to-dos', () => {
  it('move after the last item of their list', () => {
    expect(doneTarget(note, 2)).toBe(4)
  })

  it('stay put when nothing open comes after them', () => {
    expect(doneTarget(note, 3)).toBe(null)
    expect(doneTarget(['- [ ] a', '- [x] b', '- [ ] '], 0)).toBe(null)
  })

  it('stay put when they have nested lines', () => {
    expect(doneTarget(['- [ ] a', '  - sub', '- [ ] b'], 0)).toBe(null)
  })
})

describe('empty items', () => {
  it('are items with nothing written', () => {
    for (const l of ['- ', '-', '- [ ] ', '- [x]', '  * ', '1. ']) expect(isEmptyItem(l)).toBe(true)
    for (const l of ['- a', '- [ ] a', 'text', '']) expect(isEmptyItem(l)).toBe(false)
  })
})
