import { describe, expect, it } from 'vitest'
import { renderMarkdown } from '#/server/markdown.server'

describe('links into Nocha from a post', () => {
  it('a calendar link opens in place', () => {
    const html = renderMarkdown('[Dinner](/calendar/2026-12-24?open=e%3Aab%3Acd)')
    expect(html).toContain('<a href="/calendar/2026-12-24?open=e%3Aab%3Acd" class="nocha-link">Dinner</a>')
  })
  it('other relative links stay text', () => {
    expect(renderMarkdown('[x](/api/thing) [y](/calendarx?a=1)')).not.toContain('<a ')
  })
})

it('a link to a Settings section opens in place; no other path does', () => {
  expect(renderMarkdown('[Update](/settings/about)')).toContain('<a href="/settings/about" class="nocha-link">Update</a>')
  for (const p of ['/settings/../api/x', '//settings/about', '/api/post']) expect(renderMarkdown(`[x](${p})`)).not.toContain('<a ')
})
