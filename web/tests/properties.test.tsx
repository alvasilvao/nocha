// @vitest-environment happy-dom
// A note's properties, read only, over a saved article (components/Properties.tsx).
import { root } from './ui'
import { render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'

vi.doMock('@tanstack/react-router', () => ({ useLoaderData: (o: { select: (d: unknown) => unknown }) => o.select(root) }))
const { Properties } = await import('#/components/Properties')
beforeEach(() => void Object.assign(root, { notesTree: { notes: [{ id: 'Trips/Bologna', title: 'Bologna', folder: 'Trips' }] } }))

it('shows each one: an address and a note as links, tags as pills', () => {
  render(<Properties body={'---\nurl: "https://example.com/a"\nsaved: 2026-12-23\ntags: [art, bologna]\ntrip: "[[Bologna]]"\nabout: "[[Gone]]"\nodd: javascript:alert(1)\n---\nText\n'} />)
  expect(screen.getAllByRole('term').map((t) => t.textContent)).toEqual(['url', 'saved', 'tags', 'trip', 'about', 'odd'])
  expect(screen.getAllByRole('definition').map((t) => t.textContent)).toEqual(['https://example.com/a', '2026-12-23', '#art#bologna', 'Bologna', 'Gone', 'javascript:alert(1)'])
  expect(screen.getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['https://example.com/a', '/tags/art', '/tags/bologna', '/notes/trips/bologna'])
})

it('is nothing for a note without any', () => {
  expect(render(<Properties body={'Text\n\n---\n'} />).container.innerHTML).toBe('')
})
