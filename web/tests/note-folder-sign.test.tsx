// @vitest-environment happy-dom
import { root } from './ui'
import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'

const { NoteWhere } = await import('#/components/NoteWhere')

it('marks only the exact project folder in the path above a note', () => {
  Object.assign(root, { projects: [{ folder: 'Work/Garden', name: 'Plants' }] })
  const note = { id: 'Work/Garden/Seeds/Plan', folder: 'Work/Garden/Seeds' }
  const { rerender } = render(<NoteWhere note={note} />)
  expect(screen.getByLabelText('Project').nextElementSibling?.textContent).toBe('Garden')
  expect(screen.getByLabelText('Folder').nextElementSibling?.textContent).toBe('Seeds')
  rerender(<NoteWhere note={{ id: 'Other/Garden/Plan', folder: 'Other/Garden' }} />)
  expect(screen.queryByLabelText('Project')).toBeNull()
})

it('shows the project sign even when the folder is at the top level', () => {
  Object.assign(root, { projects: [{ folder: 'Garden' }] })
  render(<NoteWhere note={{ id: 'Garden/Plan', folder: 'Garden' }} />)
  expect(screen.getByLabelText('Project').nextElementSibling?.textContent).toBe('Garden')
  expect(screen.queryByLabelText('Folder')).toBeNull()
})
