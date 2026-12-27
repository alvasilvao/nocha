import { describe, expect, it } from 'vitest'
import { longQuotes, quoteText } from '#/lib/long-quotes'

const long = 'word '.repeat(80).trim()

describe('longQuotes', () => {
  it('a long quote, its source line apart', () => {
    expect(longQuotes(['text', `> ${long}`, '> — [Tutor · 27 Dec](/messages/2)', '', 'more'])).toEqual([{ start: 1, bodyEnd: 2, end: 3 }])
  })
  it('many short lines are long too', () => {
    expect(longQuotes(['> a', '> b', '> c', '> d', '> e'])).toEqual([{ start: 0, bodyEnd: 5, end: 5 }])
  })
  it('not a short one, a callout, or one in code', () => {
    expect(longQuotes(['> short', '> — [Tutor](/messages/2)', '', '> [!note] Kept', `> ${long}`, '', '```', `> ${long}`, '```'])).toEqual([])
  })
})

it('quoteText: the words without the markdown', () => {
  expect(quoteText(['> ## Title', '>', '> **Bold** and *soft*, [a page](https://example.com), [[Note|a note]], 1 \\| 2, 3 * 4 * 5', '> - item'])).toBe(
    'Title\nBold and soft, a page, a note, 1 | 2, 3 * 4 * 5\n• item',
  )
})
