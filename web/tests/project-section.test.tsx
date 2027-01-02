// @vitest-environment happy-dom
// A project's section in the side panel (components/PanelSections.tsx): the project's own page comes first in it.
import './ui'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import type { Tree } from '#/components/note-actions'
import type { ProjectLink } from '#/lib/projects'

const { PanelSections } = await import('#/components/PanelSections')

const project: ProjectLink = { id: 8, ref: 'herbs', name: 'Herbs', folder: 'Garden', archived: 0, section: 2, channel: 'dm-herbs', sidebar: 1, overview: 'Garden/README', remember: 0, memory: null }
const tree = { folders: ['Garden'], notes: [], channels: [], posts: {}, tags: [], version: 1 } as unknown as Tree

it('starts with a link to the project, and a section of my own has none', () => {
  const items = [{ kind: 'folder' as const, ref: 'Garden' }]
  render(<PanelSections sections={[{ id: 2, name: '🌱 Herbs', items }, { id: 3, name: 'Mine', items }]} projects={[project]} channels={[]} stars={[]} tree={tree} channelRow={() => null} nochas={[]} />)
  const links = (name: string) => within(screen.getByRole('region', { name })).getAllByRole('link')
  expect(links('🌱 Herbs').map((a) => a.textContent)).toEqual(['Herbs', 'Garden'])
  expect(links('🌱 Herbs')[0].getAttribute('href')).toBe('/projects/8')
  expect(links('Mine').map((a) => a.textContent)).toEqual(['Garden'])
})

it('has archive and delete in the menu of the project’s row', async () => {
  render(<PanelSections sections={[{ id: 2, name: '🌱 Herbs', items: [] }]} projects={[project]} channels={[]} stars={[]} tree={tree} channelRow={() => null} nochas={[]} />)
  fireEvent.contextMenu(screen.getByRole('link', { name: 'Herbs' }))
  expect(await screen.findByText('Archive project…')).toBeTruthy()
  expect(screen.getByText('Delete project…')).toBeTruthy()
})
