// [[Links]] in rendered messages: links to their notes, found as Obsidian does.
import { describe, expect, it } from 'vitest'
import { preview, renderMarkdown } from '#/server/markdown.server'
import { vault } from './helpers'

describe('[[links]] in a message', () => {
  it('link to the note, by name anywhere in the vault, showing its name', () => {
    vault({ 'Jobs/Cycling/2026-12-13': 'Ride', 'Research/Tour de France 2027': 'x' })
    expect(renderMarkdown('See [[Tour de France 2027]].')).toContain(
      '<a href="/notes/research/tour-de-france-2027" class="wikilink" data-note="Tour de France 2027">Tour de France 2027</a>',
    )
    // A path, a shown name, a heading.
    const html = renderMarkdown('[[Jobs/Cycling/2026-12-13|#cycling]] and [[Tour de France 2027#Stages]]')
    expect(html).toContain('href="/notes/jobs/cycling/2026-12-13" class="wikilink" data-note="Jobs/Cycling/2026-12-13" data-unmarked>#cycling</a>')
    expect(html).toContain('>Tour de France 2027 › Stages</a>')
  })

  it('with a folder and no name read as the note alone, and a block id isn\'t shown', () => {
    vault({ 'Person/Ana López': 'x' })
    expect(renderMarkdown('Call [[Person/Ana López]]')).toContain('data-note="Person/Ana López">Ana López</a>')
    expect(renderMarkdown('[[Person/Ana López#^k3f9a]]')).toContain('>Ana López</a>')
  })

  it('a rendered message follows the notes: missing, then found once the note is written', () => {
    vault({})
    expect(renderMarkdown('[[Later note]]')).toContain('wikilink-missing')
    vault({ 'Inbox/Later note': 'here now' })
    expect(renderMarkdown('[[Later note]]')).toContain('href="/notes/inbox/later-note" class="wikilink"')
  })

  it('to a note not written yet are marked missing', () => {
    vault({})
    expect(renderMarkdown('[[Someday]]')).toContain('class="wikilink wikilink-missing" data-note="Someday">Someday</a>')
  })

  it('stay text in code, and are escaped', () => {
    vault({})
    expect(renderMarkdown('`[[Not a link]]`')).not.toContain('<a')
    expect(renderMarkdown('```\n[[Nor this]]\n```')).not.toContain('<a')
    const html = renderMarkdown('[[A "quote" <b>|<script>x</script>]]')
    expect(html).not.toContain('<script>')
    expect(html).not.toContain('<b>')
  })

  it('read as their names in previews', () => {
    expect(preview('Met [[People/Olivia]]')).toBe('Met Olivia')
    expect(preview('Ride on [[Jobs/Cycling/2026-12-13|Saturday]] with [[Tour de France 2027]]')).toBe(
      'Ride on Saturday with Tour de France 2027',
    )
  })
})
