// @vitest-environment happy-dom
import { longPress, root, router, server } from './ui'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'

vi.doMock('@tanstack/react-router', () => ({
  createFileRoute: () => (o: object) => o,
  useRouter: () => router,
  getRouteApi: () => ({ useLoaderData: () => root }),
  useNavigate: () => router.navigate,
  useRouterState: ({ select }: { select: (s: object) => unknown }) => select({ location: { hash: '', pathname: '/' } }),
  useLoaderData: (o?: { select?: (d: typeof root) => unknown }) => (o?.select ? o.select(root) : root),
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => <a href={to}>{children}</a>,
}))
vi.doMock('#/components/PaneHeader', () => ({ PaneHeader: ({ children }: { children: React.ReactNode }) => <header>{children}</header> }))
vi.doMock('#/components/Composer', () => ({ Composer: () => null }))
const { Projects } = await import('#/routes/projects')
const { SectionDialogs, openNewProject } = await import('#/components/SectionDialogs')
const { AskHost } = await import('#/components/Ask')

const project = { id: 8, ref: 'herbs', name: 'Herbs', folder: 'Garden', archived: 0, section: 2, channel: 'dm-herbs', sidebar: 0, overview: 'Garden/README', remember: 1, memory: 'Garden/Memory' }
beforeEach(() => {
  Object.assign(root, { projects: [] })
  root.notesTree.folders = ['Work', 'Trips/Rome']
})
const show = () => render(<><Projects /><SectionDialogs /><AskHost /></>)

it('adopts a folder, passes the editing choice and opens its overview', async () => {
  server.newProject.mockResolvedValue({ id: 8, overview: 'Work/README' })
  show()
  fireEvent.click(screen.getByRole('button', { name: 'Set up by hand' }))
  fireEvent.change(screen.getByLabelText('Project name'), { target: { value: 'Design' } })
  fireEvent.click(screen.getByRole('combobox', { name: 'Project folder' }))
  fireEvent.click(screen.getByRole('option', { name: 'Work' }))
  fireEvent.click(screen.getByLabelText('Allow edits to project notes'))
  fireEvent.click(screen.getByRole('button', { name: 'Create project' }))
  await waitFor(() => expect(router.navigate).toHaveBeenCalledWith(expect.objectContaining({ to: '/projects/$id', params: { id: '8' } })))
  expect(server.newProject).toHaveBeenCalledWith({ data: expect.objectContaining({ name: 'Design', existing: 'Work', web: true, write: false, remember: false, sidebar: true }) })
})

it('prefills the directory from a folder action and allows skipping the section', async () => {
  server.newProject.mockResolvedValue({ id: 8, overview: 'Trips/Rome/README' })
  openNewProject('Trips/Rome')
  show()
  expect(screen.getByDisplayValue('Rome')).toBeTruthy()
  fireEvent.click(screen.getByLabelText('Allow web access'))
  fireEvent.click(screen.getByLabelText('Show as a sidebar section'))
  fireEvent.click(screen.getByRole('button', { name: 'Create project' }))
  await waitFor(() => expect(router.navigate).toHaveBeenCalledWith(expect.objectContaining({ to: '/projects/$id', params: { id: '8' } })))
  expect(server.newProject).toHaveBeenCalledWith({ data: expect.objectContaining({ name: 'Rome', existing: 'Trips/Rome', web: false, sidebar: false }) })
})

it('shows hidden projects with links to their contents, and the switches only in settings', async () => {
  Object.assign(root, { projects: [project] })
  show()
  for (const name of ['Herbs', 'Garden', 'Chat', 'Memory']) expect(screen.getByRole('link', { name })).toBeTruthy()
  for (const name of ['Show in sidebar', 'Automatic memory']) expect(screen.queryByLabelText(name)).toBeNull()
  cleanup()
  render(<ProjectHome home={home} tab="settings" query="" />)
  expect(screen.getByLabelText('Automatic memory')).toBeTruthy()
  fireEvent.click(screen.getByLabelText('Show in sidebar'))
  await waitFor(() => expect(server.showProjectSection).toHaveBeenCalledWith({ data: { id: 8, visible: true } }))
})

it('restores an archived project only after confirmation', async () => {
  Object.assign(root, { projects: [{ ...project, archived: 1 }] })
  show()
  expect(screen.queryByRole('button', { name: 'Restore' })).toBeNull()
  fireEvent.contextMenu(screen.getByText('/:herbs'))
  fireEvent.click(await screen.findByText('Restore project…'))
  expect(await screen.findByText('Restore Herbs?')).toBeTruthy()
  expect(server.archiveProject).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Restore' }))
  await waitFor(() => expect(server.archiveProject).toHaveBeenCalledWith({ data: { id: 8, archived: false } }))
})

it('offers archive and delete on a long-press of a project', async () => {
  Object.assign(root, { projects: [project] })
  show()
  for (const name of ['Archive', 'Delete']) expect(screen.queryByRole('button', { name })).toBeNull()
  await longPress(screen.getByText('/:herbs'))
  expect(await screen.findByText('Archive project…')).toBeTruthy()
  fireEvent.click(screen.getByText('Delete project…'))
  expect(await screen.findByText('Delete Herbs?')).toBeTruthy()
  expect(screen.getByText(/The notes, conversations, agent and jobs stay/)).toBeTruthy()
  expect(server.removeProject).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Delete project' }))
  await waitFor(() => expect(server.removeProject).toHaveBeenCalledWith({ data: 8 }))
  expect(router.navigate).not.toHaveBeenCalled()
})

const { ProjectHome } = await import('#/components/ProjectHome')
const home = {
  project, problems: { folderGone: false, moved: '' }, access: null, overview: '<h2>Planting plan</h2>', notes: [],
  settings: { agentName: 'herbs', name: project.name, id: project.id, icon: '🌱', description: '', instructions: 'Be brief.', write: true, web: false, version: 'v1' },
  posts: [{ id: 5, channel: 'bed-check', title: 'Bed check', when: 'Today', last: 'Dry soil' }],
  conversations: { rows: [{ id: 2, channel: project.channel, title: 'Seeds', when: 'Today', replies: 1, last: 'Basil' }], more: false },
  todos: [{ noteId: 'Garden/Plan', text: 'Plant', raw: '- [ ] Plant', line: 1, due: null }],
}

it('opens project activity and completes a task in the source note', async () => {
  server.setTodoDone.mockResolvedValue({ ok: true, line: 1, raw: '- [x] Plant' })
  render(<ProjectHome home={home} tab="overview" query="" />)
  expect(screen.getByText('Planting plan')).toBeTruthy()
  expect(screen.getByText('Seeds')).toBeTruthy()
  fireEvent.click(screen.getByLabelText('Complete Plant'))
  await waitFor(() => expect(server.setTodoDone).toHaveBeenCalledWith({ data: { noteId: 'Garden/Plan', raw: '- [ ] Plant', line: 1, done: true } }))
})

it('requires confirmation before saving broader permissions', async () => {
  render(<><ProjectHome home={home} tab="settings" query="" /><AskHost /></>)
  fireEvent.click(screen.getByLabelText('Allow web access'))
  fireEvent.click(screen.getByText('Save changes'))
  expect(server.saveProjectSettings).not.toHaveBeenCalled()
  expect(await screen.findByText('The agent will be able to access the web.')).toBeTruthy()
  fireEvent.click(await screen.findByText('Allow and save'))
  await waitFor(() => expect(server.saveProjectSettings).toHaveBeenCalledWith({ data: { ...home.settings, web: true } }))
})

it('suggests a free name for a Nocha project and allows a custom agent name', async () => {
  server.newProject.mockResolvedValue({ id: 8 })
  show()
  fireEvent.click(screen.getByRole('button', { name: 'Set up by hand' }))
  fireEvent.change(screen.getByLabelText('Project name'), { target: { value: 'Nocha' } })
  const agent = screen.getByLabelText('Agent name') as HTMLInputElement
  expect(agent.value).toBe('nocha-2')
  fireEvent.change(agent, { target: { value: 'nocha-dev' } })
  fireEvent.click(screen.getByRole('button', { name: 'Create project' }))
  await waitFor(() => expect(server.newProject).toHaveBeenCalledWith({ data: expect.objectContaining({ name: 'Nocha', agentName: 'nocha-dev' }) }))
})

it('starts a project conversation in the default DM and preserves an unsent draft', async () => {
  const { keptText, setKeptText } = await import('#/lib/kept-text')
  const box = 'new-thread:dm-nocha'
  show()
  const ask = screen.getByRole('button', { name: 'New project' })
  fireEvent.click(ask)
  expect(router.history.push).toHaveBeenCalledWith('/dms/nocha/new', expect.anything())
  expect(keptText(box)).toContain('create a project')
  setKeptText(box, 'Keep this')
  fireEvent.click(ask)
  expect(keptText(box)).toBe('Keep this')
  setKeptText(box, '')
})

it('opens the form from New project when nothing answers here', () => {
  root.runner = false
  show()
  expect(screen.queryByRole('button', { name: 'Set up by hand' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'New project' }))
  expect(screen.getByLabelText('Project name')).toBeTruthy()
  expect(router.history.push).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
})

it('names the folder in the message, and sets that folder up by hand from there', async () => {
  const { keptText, setKeptText } = await import('#/lib/kept-text')
  const { askForProject } = await import('#/lib/ask-project')
  const { NewThread } = await import('#/components/threads/NewThread')
  const box = 'new-thread:dm-nocha'
  setKeptText(box, '')
  askForProject(router as never, 'Work')
  askForProject(router as never, 'Trips/Rome')
  expect(keptText(box)).toBe('Nocha, help me create a project from my folder “Trips/Rome”. ')
  render(<><NewThread channel="dm-nocha" who={{ label: 'Nocha', icon: '🌙' }} onClose={() => {}} onAsked={() => {}} /><SectionDialogs /></>)
  fireEvent.click(screen.getByRole('button', { name: 'Set up by hand' }))
  expect(screen.getByDisplayValue('Rome')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  setKeptText(box, keptText(box) + 'Plan our week')
  askForProject(router as never, 'Work')
  expect(keptText(box)).toContain('Plan our week')
  setKeptText(box, '')
})

it('suggests where a moved folder is now and makes a deleted agent again', async () => {
  root.notesTree.folders = ['Work', 'Yard']
  render(<ProjectHome home={{ ...home, settings: null, project: { ...project, agentGone: true }, problems: { folderGone: true, moved: 'Yard' } }} tab="overview" query="" />)
  fireEvent.click(screen.getByRole('button', { name: 'Use this folder' }))
  await waitFor(() => expect(server.repairProject).toHaveBeenCalledWith({ data: { id: 8, folder: 'Yard' } }))
  await waitFor(() => expect((screen.getByRole('button', { name: 'Make @herbs again' }) as HTMLButtonElement).disabled).toBe(false))
  fireEvent.click(screen.getByRole('button', { name: 'Make @herbs again' }))
  await waitFor(() => expect(server.repairProject).toHaveBeenCalledWith({ data: { id: 8, agent: true } }))
})

it('lists the jobs of the project’s agent alone, with their posts, and adds one for it', async () => {
  const { keptText, setKeptText } = await import('#/lib/kept-text')
  const job = (name: string, label: string) => ({
    name, label, icon: '🌿', post: { kind: 'channel' as const }, template: null, model: '', models: [], pinned: false, instructions: '', ownPrompt: true,
    schedule: ['08:00'], paused: false, when: 'Daily 08:00', next: null, last: null, result: 'never' as const, log: [], access: [], reach: { web: false, connectors: [] },
  })
  const agent = (id: string, jobs: ReturnType<typeof job>[]) => ({
    id, label: id, icon: '🌱', about: '', model: '', models: [], default: id === 'nocha', soul: '', limits: null, limitsError: '', limitsAccess: [], dm: null, reach: { web: false, connectors: [] }, jobs,
  })
  const agents = { now: Date.now(), page: { errors: {}, agents: [agent('nocha', [job('brief', 'Brief')]), agent('herbs', [job('bed-check', 'Check the beds')])] } }
  const { rerender } = render(<ProjectHome home={home} agents={agents} tab="jobs" query="" />)
  expect(screen.getByText(/Check the beds/)).toBeTruthy()
  expect(screen.queryByText(/Brief/)).toBeNull()
  expect(screen.getByText('Dry soil')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'New job' }))
  expect(keptText('new-thread:dm-nocha')).toBe('Nocha, give herbs a new job: ')
  setKeptText('new-thread:dm-nocha', '')
  rerender(<ProjectHome home={{ ...home, project: { ...project, archived: 1 } }} agents={agents} tab="jobs" query="" />)
  expect(screen.queryByRole('button', { name: 'New job' })).toBeNull()
  rerender(<ProjectHome home={home} tab="overview" query="" />)
  expect(screen.getByText('Latest from its jobs')).toBeTruthy()
})
