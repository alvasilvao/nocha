import { describe, expect, it } from 'vitest'
import { goesToPage, isNochaLink, linkedNote } from '#/lib/nocha-links'
import { renderMarkdown } from '#/server/markdown.server'
import { todoHtml } from '#/server/todos.server'

describe('a [text](/address) to a page of Nocha', () => {
  it('is a link in a post, for its pages only', () => {
    for (const p of ['/messages/48?b=%5Ek3f9a', '/channels/italian', '/dms/nocha/new', '/notes/projects/links', '/notes/a#Left', '/folders/projects', '/tags/sport/cycling', '/todo', '/calendar/day/2026-12-28', '/notes/today'])
      expect(isNochaLink(p), p).toBe(true)
    for (const p of ['/api/post', '//evil.example/x', '/notes//evil', '/channels/../api/x', '/channels/%2e%2E/api/x', '/channels/..', '/dms/nocha/new?text=x', '/pair', '/share?text=x', '/notes/a\\b', '/todo/x'])
      expect(isNochaLink(p), p).toBe(false)
  })
  it('is a pill if it goes to another page; a message and a note open beside, underlined', () => {
    for (const p of ['/channels/italian', '/settings/ai', '/calendar', '/notes/today', '/folders/projects']) {
      expect(goesToPage(p), p).toBe(true)
      expect(renderMarkdown(`[x](${p})`), p).toContain('class="nocha-link page-link"')
      if (p !== '/calendar') expect(todoHtml(`[x](${p})`), p).toContain('class="page-link" data-internal')
    }
    for (const p of ['/messages/48', '/m/48', '/notes/projects/links']) {
      expect(goesToPage(p), p).toBe(false)
      expect(renderMarkdown(`[x](${p})`), p).toContain('class="nocha-link"')
    }
    expect(goesToPage('https://example.com/channels/x')).toBe(false)
  })
  it('names the note and the line', () => {
    expect(linkedNote('/notes/people/ana-l%C3%B3pez#Left%20over')).toEqual({ slug: 'people/ana-lópez', line: 'Left over' })
    expect(linkedNote('/notes/%E0%A4%A')).toBeNull()
  })
})

it('a #tag in a to-do is the pill a post has', () => {
  expect(todoHtml('Water it #garden')).toBe('Water it <a href="/tags/garden" class="tag" data-tag="garden">#garden</a>')
})
