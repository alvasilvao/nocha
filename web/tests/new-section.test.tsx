// @vitest-environment happy-dom
// Make a section: the page that says what a section is, whose button starts one (routes/new-section.tsx).
import './ui'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'

const setup = { left: ['section'], done: [] as string[] }
const add = vi.fn(async () => {})
vi.doMock('@tanstack/react-router', () => ({
  createFileRoute: () => (o: object) => o,
  useLoaderData: (o: { select: (d: unknown) => unknown }) => o.select({ setup }),
}))
vi.doMock('#/components/PanelSections', () => ({ useNewSection: () => add }))
vi.doMock('#/components/LookAround', () => ({ WantEnd: ({ step }: { step: string }) => <p>End of {step}</p> }))
vi.doMock('#/components/PaneHeader', () => ({ PaneHeader: ({ title }: { title: string }) => <h1>{title}</h1> }))
const { NewSection } = await import('#/routes/new-section')
const { STEPS } = await import('#/lib/setup-steps')

beforeEach(() => {
  add.mockClear()
  Object.assign(setup, { left: ['section'], done: [] })
})

it('is where the step opens, and asks for nothing until the button', () => {
  expect(STEPS.section.link).toEqual({ to: '/new-section' })
  render(<NewSection />)
  expect(add).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'New section' }))
  expect(add).toHaveBeenCalledOnce()
  expect(screen.getByText('End of section')).toBeTruthy() // Skip, then the way on
})

it('says it’s done', () => {
  Object.assign(setup, { left: [], done: ['section'] })
  render(<NewSection />)
  expect(screen.getByText('Your section is in the side panel')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Another section' })).toBeTruthy()
})
