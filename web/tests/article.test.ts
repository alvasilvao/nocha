// A saved link's text as a note (server/article.server.ts): a stranger's page, so nothing in it may act.
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { articleMarkdown, readingView, saveArticle } from '#/server/article.server'
import { db } from '#/server/db.server'
import { renderMarkdown } from '#/server/markdown.server'
import { readNoteFile } from '#/server/notes.server'
import { ROOT } from '#/server/paths.server'

const filler = 'An ordinary sentence of the article, long enough to count as text. '.repeat(12)
const html = `<html><head><title>T</title></head><body><article>
  <h1>Heading</h1><p>${filler}</p>
  <p>[[Secret note]] ![[Other]] #tag ==mark== &lt;script&gt;alert(1)&lt;/script&gt;</p>
  <p>- [ ] not a to-do</p>
  <p><a href="/next">next</a> <a href="javascript:alert(1)">bad</a> <img src="pic.png" alt="a"></p>
  <pre><code class="language-dataview">LIST FROM ""</code></pre>
  <script>alert(2)</script></article></body></html>`

describe('an article as a note', () => {
  it('keeps the text and nothing that acts', () => {
    const md = articleMarkdown(html, 'https://example.com/a/b')!
    expect(md).toContain('[next](https://example.com/next)')
    expect(md).toContain('![a](https://example.com/a/pic.png)')
    expect(md).not.toMatch(/javascript:|alert\(2\)|```dataview|(?<!\\)\[\[|(?<!\\)#tag|(?<!\\)==|(?<!\\)<script/)
    const shown = renderMarkdown(md)
    expect(shown).not.toMatch(/<script|wikilink|class="tag|type="checkbox"/)
  })

  it('is null without an article', () => {
    expect(articleMarkdown('<html><body><p>Log in</p></body></html>', 'https://example.com')).toBeNull()
  })

  it('is shown without its properties and link line', () => {
    const body = '---\nurl: "https://www.example.com/x"\nsaved: 2026-01-01\n---\n[Original](https://www.example.com/x)\n\nThe text.\n\n![](https://example.com/p.jpg)\n'
    const view = readingView('Reading/X', body)!
    expect(view.site).toBe('example.com')
    expect(view.html).toMatch(/^<p>The text\./)
    expect(view.html).toContain('<img src="/api/img?u=')
    expect(view.html).not.toMatch(/Original|saved:/)
    expect(readingView('Notes/X', body)).toBeNull()
    expect(readingView('Reading/Mine', 'No properties')).toBeNull()
  })

  it('is written once to Reading', async () => {
    const url = 'https://example.com/long'
    db.prepare("INSERT INTO saved (kind, url, title, created_at) VALUES ('read', ?, 'A: long/read?', ?)").run(url, Date.now())
    const page = async () => ({ html, url })
    const id = await saveArticle(url, page)
    expect(id).toBe('Reading/A long read')
    expect(await saveArticle(url, page)).toBe(id)
    expect(readNoteFile(id!)).toContain(`url: "${url}"`)
    expect(fs.readFileSync(path.join(ROOT, 'state', 'reading-folders'), 'utf8')).toBe('Reading\n')
  })
})
