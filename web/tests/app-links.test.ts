import { describe, expect, it } from 'vitest'
import { renderMarkdown } from '#/server/markdown.server'

describe('links into Nocha from a post', () => {
  it('a calendar link opens in place', () => {
    const html = renderMarkdown('[Dinner](/calendar?date=2026-12-24&open=e%3Aab%3Acd)')
    expect(html).toContain('<a href="/calendar?date=2026-12-24&amp;open=e%3Aab%3Acd" class="nocha-link">Dinner</a>')
  })
  it('other relative links stay text', () => {
    expect(renderMarkdown('[x](/api/thing) [y](/calendarx?a=1)')).not.toContain('<a ')
  })
})
