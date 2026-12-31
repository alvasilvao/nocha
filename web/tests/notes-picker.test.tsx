// @vitest-environment happy-dom
import { server } from './ui'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, it } from 'vitest'

const { NotesPicker } = await import('#/components/NotesPicker')
const { AskHost } = await import('#/components/Ask')

it.each([
  ['local', 'browseFolders', 'chooseNotesFolder'],
  ['host', 'browseHostFolders', 'chooseHostFolder'],
])('warns before switching the %s folder and respects Cancel', async (kind, browse, choose) => {
  server[browse].mockResolvedValue({ path: '/Work', here: { name: 'Work' }, folders: [], roots: ['/'], usable: true, home: '/', current: '/Personal' })
  server[choose].mockResolvedValue({ restarting: false })
  render(
    <>
      <NotesPicker path="/Personal" host={kind === 'host' ? '/Personal' : null} count={1} />
      <AskHost />
    </>,
  )
  fireEvent.click(screen.getByText('Use another folder'))
  const use = await screen.findByText('Use Work')
  fireEvent.click(use)
  const dialog = await screen.findByRole('dialog')
  expect(dialog.textContent).toContain('Scheduled jobs')
  expect(dialog.textContent).toContain('run logs')
  fireEvent.click(within(dialog).getByText('Cancel'))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(server[choose]).not.toHaveBeenCalled()
  fireEvent.click(use)
  fireEvent.click(await screen.findByText('Switch folder'))
  await waitFor(() => expect(server[choose]).toHaveBeenCalledWith({ data: '/Work' }))
})

it('shows the warning with the terminal command', () => {
  render(<NotesPicker path="/notes" mounted count={1} />)
  fireEvent.click(screen.getByText('Use another folder'))
  expect(screen.getByText(/Scheduled jobs/)).toBeTruthy()
  expect(screen.getByText('bin/nocha notes')).toBeTruthy()
})
