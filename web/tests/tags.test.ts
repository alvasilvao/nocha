import { describe, expect, it } from 'vitest'
import { allTags, notesTagged, saveNote, refresh } from '#/server/notes.server'
import { renderMarkdown } from '#/server/markdown.server'
import { cleanTag, frontmatterTags, inlineTags, isUnder, tagPath, tagsOf } from '#/lib/tags'
import { vault } from './helpers'

describe('tags in a note', () => {
  it('finds #tags at a line start, after a space or (, as Obsidian does', () => {
    expect(tagsOf('#idea first\nthen (#sport/cycling) and #a-b_c.')).toEqual(['idea', 'sport/cycling', 'a-b_c'])
  })

  it('skips what isn’t a tag: headings, numbers, words with # inside, code, links, urls', () => {
    const body = [
      '# Heading',
      '## Sub #real',
      'C#sharp and issue #42',
      '`#code` and',
      '```',
      '#fenced',
      '```',
      '[[Note#Heading]] [[Feeds/x|#alias]] [#text](https://e.com/#frag) https://e.com/#bare',
    ].join('\n')
    expect(tagsOf(body)).toEqual(['real'])
  })

  it('reads the frontmatter’s tags, in each way YAML writes a list', () => {
    expect(frontmatterTags('tags: [idea, "sport/cycling"]')).toEqual(['idea', 'sport/cycling'])
    expect(frontmatterTags('tags: idea, #football')).toEqual(['idea', 'football'])
    expect(frontmatterTags('title: x\ntags:\n  - idea\n  - travel\nother: y')).toEqual(['idea', 'travel'])
    expect(frontmatterTags('tag: one')).toEqual(['one'])
  })

  it('counts each tag once, case aside, as first written; frontmatter first', () => {
    expect(tagsOf('---\ntags: [Idea]\n---\n#idea #IDEA #travel')).toEqual(['Idea', 'travel'])
  })

  it('gives each inline tag’s position, for the editor', () => {
    expect(inlineTags('x #a `#b` #c')).toEqual([
      { tag: 'a', at: 2 },
      { tag: 'c', at: 10 },
    ])
  })

  it('cleans names and nests', () => {
    expect(cleanTag('#a/b/')).toBe('a/b')
    expect(cleanTag('2024')).toBeNull()
    expect(cleanTag('a//b')).toBeNull()
    expect(isUnder('Sport/Cycling', 'sport')).toBe(true)
    expect(isUnder('sporty', 'sport')).toBe(false)
    expect(tagPath('sport/año')).toBe('/tags/sport/a%C3%B1o')
  })
})

describe('the tag index', () => {
  it('lists every tag with its notes, parents counting their nested tags', () => {
    vault({ A: '#sport/cycling', B: '#sport #idea', 'Inbox/C': '---\ntags: [Idea]\n---\nx' })
    expect(allTags()).toEqual([
      { tag: 'idea', count: 2 },
      { tag: 'sport', count: 2 },
      { tag: 'sport/cycling', count: 1 },
    ])
    expect(notesTagged('sport').map((e) => e.id).sort()).toEqual(['A', 'B'])
    expect(notesTagged('IDEA').map((e) => e.id).sort()).toEqual(['B', 'Inbox/C'])
    expect(notesTagged('sport/cycling').map((e) => e.id)).toEqual(['A'])
  })

  it('leaves out the archive (daily-review’s originals)', () => {
    vault({ 'Daily/2026-12-14': '#idea', 'Archive/Daily/2026-12-14 (original)': '#idea #only-here' })
    expect(allTags()).toEqual([{ tag: 'idea', count: 1 }])
    expect(notesTagged('idea').map((e) => e.id)).toEqual(['Daily/2026-12-14'])
  })

  it('follows edits', () => {
    vault({ A: '#one' })
    expect(allTags().map((t) => t.tag)).toEqual(['one'])
    const hash = refresh().get('A')!.hash
    saveNote('A', '#two', hash)
    expect(allTags().map((t) => t.tag)).toEqual(['two'])
  })
})

describe('tags in posts', () => {
  it('render as links to their page, not after a word, nor in a link’s text', () => {
    expect(renderMarkdown('x #sport/cycling y')).toContain('<a href="/tags/sport/cycling" class="tag" data-tag="sport/cycling">#sport/cycling</a>')
    expect(renderMarkdown('C#sharp **b**#c issue #42')).not.toContain('class="tag"')
    expect(renderMarkdown('[#text](https://e.com)')).not.toContain('class="tag"')
    expect(renderMarkdown('`#code`')).not.toContain('class="tag"')
    expect(renderMarkdown('(#a/)')).toContain('>#a</a>/)')
  })
})

describe('a tag’s lines', () => {
  it('are the lines carrying the tag or one nested in it, as plain text, each once', async () => {
    const { tagLines } = await import('#/server/notes.server')
    const body = [
      '---',
      'tags: [idea]',
      '---',
      '## Plans #idea',
      '- [ ] Call [[People/Katherine|Katherine]] about **yoga** #idea #idea/yoga',
      '- Something else #travel',
      '`#idea` in code',
    ].join('\n')
    expect(tagLines(body, 'idea')).toEqual(['Plans #idea', 'Call Katherine about yoga #idea #idea/yoga'])
    expect(tagLines(body, 'IDEA/yoga')).toEqual(['Call Katherine about yoga #idea #idea/yoga'])
    expect(tagLines('---\ntags: [x]\n---\nno inline', 'x')).toEqual([])
  })
})

describe('a backlink’s lines', () => {
  it('are the lines linking to the note, as plain text, not in code', async () => {
    const { linkLines } = await import('#/server/notes.server')
    vault({ 'People/Katherine': '', 'People/Other': '' })
    const body = [
      '## Log',
      '- 11:50 Hard yoga class with [[People/Katherine|Katherine]] at **Riverside**',
      '- Lunch with [[Other]]',
      '`[[Katherine]]` in code',
      '- [x] Pay [Katherine](People/Katherine.md) for December',
    ].join('\n')
    expect(linkLines(body, 'People/Katherine')).toEqual(['11:50 Hard yoga class with Katherine at Riverside', 'Pay Katherine for December'])
  })
})

describe('backlinks and the archive', () => {
  it('leave the archive out, and read escaped checkboxes as plain text', async () => {
    const { backlinksOf, linkLines } = await import('#/server/notes.server')
    vault({ A: '', 'Daily/2026-12-14': '- [x] Saw [[A]]', 'Archive/Daily/2026-12-14 (original)': '- \\[x] Saw [[A]]' })
    expect(backlinksOf('A').map((e) => e.id)).toEqual(['Daily/2026-12-14'])
    expect(linkLines('- \\[x] Saw [[A]] \\*really\\*', 'A')).toEqual(['Saw A really'])
  })
})

describe('quotes (![[embeds]]) and block ids', () => {
  it('show the quoted line with its items, a section, or say what’s gone; ids hidden', () => {
    vault({
      Ideas: '# Ideas\n- Build tag pages #idea ^abc123\n  - with lines\n- other\n\n## Later\nlater text ^lat\n## End\nend',
    })
    const html = renderMarkdown('Morning\n![[Ideas#^abc123]]\nand ![[Ideas]] inline\n\n![[Ideas#Later]]\n![[Ideas#^gone]]\n![[Nope]]\n- [ ] todo ^tid')
    expect(html).toContain('<div class="embed" data-embed="Ideas#^abc123" data-quote=')
    expect(html).toMatch(/Build tag pages <a[^>]+class="tag"[^>]*>#idea<\/a><ul>\s*<li>with lines/)
    expect(html).toContain('>Ideas › Later</a></p><p>later text</p>')
    expect(html).toContain('The quoted line is gone from it.')
    expect(html).toContain('That note isn’t there.')
    expect(html).toContain('and <a href="/notes/ideas" class="wikilink" data-note="Ideas">Ideas</a> inline')
    expect(html.replace(/data-embed="[^"]*"/g, "")).not.toMatch(/\^(abc123|lat|tid)/)
  })

  it('go to what’s quoted, and a > quote is marked when it says where it’s from', () => {
    vault({ A: 'a line ^a1' })
    expect(renderMarkdown('![[A#^a1]]')).toContain('<p class="embed-head"><a href="/notes/a#%5Ea1"')
    const from = '<blockquote class="quote-from">'
    expect(renderMarkdown('> words\n> — [[A#^a1|A]]')).toContain(from)
    expect(renderMarkdown('> words\n>\n> — [Tutor · 27 Dec](/messages/48?b=%5Ek3f9a)')).toContain(from)
    for (const md of ['> words', '> words [[A]]', '> words\n> — [[Gone]]', '> words\n> — [Site](https://example.com)']) expect(renderMarkdown(md)).not.toContain(from)
  })

  it('don’t nest: a quote inside a quote is a link', () => {
    vault({ A: 'a line ^a1\n![[B]]', B: 'b text' })
    const html = renderMarkdown('![[A]]')
    expect(html).toContain('a line')
    expect(html).not.toContain('b text')
  })
})
