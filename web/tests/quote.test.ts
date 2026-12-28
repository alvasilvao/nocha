import { describe, expect, it } from 'vitest'
import { quoteAround, quoteMarkdown, quoteSource } from '#/lib/quote'
import { anchorQuote, findQuotedLine, findRefLine, plainLine } from '#/lib/blocks'
import { keepBlockIds } from '#/server/job-notes.server'
import { renderMarkdown } from '#/server/markdown.server'

describe('quoting selected text', () => {
  it('quotes each line and links back to the note', () => {
    expect(quoteMarkdown('Third-tier Antequera knock\nVillarreal out ', { note: 'Jobs/Football/2026-12-16', label: '⚽ Football · 16 Dec' })).toBe(
      '> Third-tier Antequera knock\n> Villarreal out\n> — [[Jobs/Football/2026-12-16|⚽ Football · 16 Dec]]\n',
    )
  })

  it('keeps one blank line between paragraphs, drops block ids, and links a plain message by its address', () => {
    expect(quoteMarkdown('one ^k3f9a\n\n\n\ntwo\n\n', { msg: 48, label: 'Alerts · 3 Dec' })).toBe('> one\n>\n> two\n> — [Alerts · 3 Dec](/messages/48)\n')
  })

  it('keeps the label from breaking the link', () => {
    expect(quoteMarkdown('x', { note: 'A', label: 'a [b] | c' })).toBe('> x\n> — [[A|a b  c]]\n')
  })
})

describe('linking a quote to its line', () => {
  it('links to the line in a note, and to the line in a post by its address', () => {
    expect(quoteMarkdown('x', { note: 'Notes/Ideas', label: 'Ideas', ref: '^k3f9a' })).toBe('> x\n> — [[Notes/Ideas#^k3f9a|Ideas]]\n')
    expect(quoteMarkdown('x', { msg: 48, note: 'Jobs/Football/2026-12-16', label: 'Football', ref: '^k3f9a' })).toBe(
      '> x\n> — [Football](/messages/48?b=%5Ek3f9a)\n',
    )
    expect(quoteMarkdown('x', { msg: 48, label: 'Football', ref: 'Big match' })).toBe('> x\n> — [Football](/messages/48?b=Big%20match)\n')
  })

  it('reads a line as it shows on screen', () => {
    expect(plainLine('- [ ] **Buy** [[Shop/Milk|milk]] at [the shop](https://x.y) ^abc123')).toBe('buy milk at the shop')
    expect(plainLine('### Antequera knock *Villarreal* out')).toBe('antequera knock villarreal out')
  })

  const body = '# Day\n\n- first thing\n- Antequera **knock** Villarreal out on penalties\n\n## Big match\nmore\n'

  it('finds the line a quote of rendered text starts on, and marks it once', () => {
    expect(findQuotedLine(body, 'knock Villarreal out\nmore words')).toBe(3)
    const a = anchorQuote(body, 'Antequera knock Villarreal')!
    expect(a.ref).toMatch(/^\^[a-z0-9]{6}$/)
    expect(a.body.split('\n')[3]).toBe(`- Antequera **knock** Villarreal out on penalties ${a.ref}`)
    expect(anchorQuote(a.body, 'knock Villarreal')).toEqual({ body: a.body, ref: a.ref })
    expect(findRefLine(a.body, a.ref)).toBe(3)
  })

  it('points at a heading by its text, prefers the editor\'s line, and gives up on what isn\'t there', () => {
    expect(anchorQuote(body, 'Big match')).toEqual({ body, ref: 'Big match' })
    expect(findRefLine(body, 'big match')).toBe(5)
    expect(findQuotedLine('a thing\nb\na thing\n', 'a thing', 2)).toBe(2)
    expect(anchorQuote(body, 'not in it at all')).toBeNull()
    expect(anchorQuote(body, 'a')).toBeNull()
  })

  it('keeps block ids on lines a job writes again unchanged', () => {
    expect(keepBlockIds('one ^aaa111\ntwo\nthree ^bbb222', 'one\nnew\nthree changed')).toBe('one ^aaa111\nnew\nthree changed')
  })

  it('renders the links to a line, and marks the lines that can be linked to', () => {
    const html = renderMarkdown('> x\n> — [Football](/messages/48?b=%5Ek3f9a)\n\nline ^k3f9a\n\n[[Missing note#^abc123|there]]')
    expect(html).toContain('<a href="/messages/48?b=%5Ek3f9a" class="nocha-link">Football</a>')
    expect(html).toContain('line<span data-block="k3f9a"></span>')
    expect(html).toContain('href="/notes/missing-note#%5Eabc123"')
    expect(renderMarkdown('[x](/settings)')).not.toContain('<a')
  })
})

describe('where a quote is from', () => {
  it('reads back what quoteMarkdown writes', () => {
    const last = (src: Parameters<typeof quoteMarkdown>[1]) => quoteSource(quoteMarkdown('words', src).trimEnd().split('\n').at(-1)!)
    expect(last({ note: 'Notes/Ideas', label: 'Ideas', ref: '^k3f9a' })).toBe('Notes/Ideas#^k3f9a|Ideas')
    expect(last({ msg: 48, label: 'Tutor · 27 Dec', ref: '^k3f9a' })).toBe('/messages/48?b=%5Ek3f9a')
    expect(last({ label: 'Someone' })).toBeNull()
    expect(quoteSource('> — [Site](https://example.com)')).toBeNull()
  })
  it('finds the quote around a line, one by one', () => {
    const lines = ['> a', '> b', '> — [[A]]', '> c', '> — [[B]]', 'text', '> no source', 'text']
    const at = (n: number) => quoteAround((i) => lines[i - 1], lines.length, n)
    expect(at(2)).toEqual({ start: 1, end: 3, source: 'A' })
    expect(at(4)).toEqual({ start: 4, end: 5, source: 'B' })
    expect(at(7)).toBeNull()
  })
})
