// Links written the ways Obsidian writes them: in a table, from the note's own folder, to a note with a dot in its name,
// to a heading under another, to a part of a file.
import fs from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'
import { findRefLine } from '#/lib/blocks'
import { fullTarget, linkLabel } from '#/lib/note-links'
import { renderMarkdown } from '#/server/markdown.server'
import { filesChanged } from '#/server/attachments.server'
import { backlinksOf, embedSource, NOTES_DIR, renameFolder, renameNote } from '#/server/notes.server'
import { read, vault } from './helpers'

const row = (link: string) => `| a |\n|---|\n| ${link} |\n`

it('a link in a table is a link to its note, and follows it when renamed', () => {
  vault({ 'A/Old': 'x', Table: row('[[Old\\|shown]] and [[Old#One\\|part]]') })
  expect(backlinksOf('A/Old').map((e) => e.id)).toEqual(['Table'])
  expect(renameNote('A/Old', 'A/New')).toBe(1)
  expect(read('Table')).toBe(row('[[New\\|shown]] and [[New#One\\|part]]'))
})

it('a relative link is found from its note, and stays relative when what it points to is renamed or moved', () => {
  vault({ 'A/Old': 'x', 'Z/Old': 'y', 'B/C/Links': '[[../../A/Old|o]] [m](../../A/Old.md#One) [[./Near]] [[../../../Out]]', 'B/C/Near': 'n' })
  expect(backlinksOf('A/Old').map((e) => e.id)).toEqual(['B/C/Links'])
  expect(backlinksOf('Z/Old')).toEqual([])
  renameNote('A/Old', 'D/New')
  expect(read('B/C/Links')).toBe('[[../../D/New|o]] [m](../../D/New.md#One) [[./Near]] [[../../../Out]]')
})

it("a moved note's own relative links still lead where they did, to files too", () => {
  vault({ 'A/Tour': 'x', 'B/Links': '[[../A/Tour]] ![](../Files/map.png) [[../Nowhere]]' })
  fs.mkdirSync(path.join(NOTES_DIR, 'Files'))
  fs.writeFileSync(path.join(NOTES_DIR, 'Files', 'map.png'), 'x')
  renameNote('B/Links', 'B/Deep/Links')
  expect(read('B/Deep/Links')).toBe('[[../../A/Tour]] ![](../../Files/map.png) [[../Nowhere]]')
})

it('a folder moved: relative links into it and out of it are fixed, those inside it stay', () => {
  vault({ 'A/One': '[[../B/Two]] [[./Three]]', 'A/Three': 'x', 'B/Two': '[[../A/One]]' })
  renameFolder('A', 'P/A')
  expect(read('P/A/One')).toBe('[[../../B/Two]] [[./Three]]')
  expect(read('B/Two')).toBe('[[../P/A/One]]')
})

it('a relative target from the top of the notes; nothing outside them', () => {
  expect(fullTarget('../A/Old', 'B')).toBe('A/Old')
  expect(fullTarget('./Old', 'B/C')).toBe('B/C/Old')
  expect(fullTarget('../../Old', 'B')).toBe('')
  expect(fullTarget('A/Old', 'B')).toBe('A/Old')
})

it('a note with a dot in its name is a note', () => {
  vault({ 'A/Version 1.2': 'x', 'Plan v1.b': 'y' })
  expect(renderMarkdown('[[Version 1.2]] [[Plan v1.b]]')).not.toContain('file-missing')
  expect(renderMarkdown('[[Version 1.2]]')).toContain('href="/notes/a/version-1.2"')
  // Not there yet: a note to make, not a missing file.
  expect(renderMarkdown('[[Version 1.3]]')).toContain('wikilink-missing')
  expect(renderMarkdown('[[gone.pdf]]')).toContain('file-missing')
})

it("a file is found with what's after its #, and a PDF opens at it", () => {
  vault({})
  for (const f of ['doc.pdf', 'img.png']) fs.writeFileSync(path.join(NOTES_DIR, f), 'x')
  filesChanged()
  expect(renderMarkdown('![[doc.pdf#page=3&height=400]]')).toContain('href="/api/file/doc.pdf#page=3&amp;height=400"')
  const img = renderMarkdown('![[img.png#invert|100]]')
  expect(img).toContain('src="/api/file/img.png"')
  expect(img).toContain('width="100"')
})

it('a heading under another is found under it', () => {
  const body = '# One\n## Sub\nfirst\n# Two\n## Sub\nsecond\n# 🔭\nstars\n'
  vault({ Old: body })
  expect(embedSource('Old#Two#Sub')).toMatchObject({ ok: true, md: 'second' })
  expect(embedSource('Old#Sub')).toMatchObject({ ok: true, md: 'first' })
  expect(embedSource('Old#🔭')).toMatchObject({ ok: true, md: 'stars' })
  expect(embedSource('Old#Two#Gone')).toMatchObject({ ok: false, why: 'heading' })
  expect(findRefLine(body, 'Two#Sub')).toBe(4)
  expect(linkLabel('Old#Two#Sub')).toBe('Old › Two › Sub')
})
