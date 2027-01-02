import { renderMarkdown } from '#/server/markdown.server'
import { referencedProjects } from '#/server/places.server'
import { REPLIES_DIR, setLauncher } from '#/server/answers.server'
import { clearRuns } from '#/server/answer-runs.server'
import { askClaude } from '#/server/agent.server'
import { projectHome } from '#/server/project-home.server'
import { postMessage } from '#/server/messages.server'
import { restoreTrashed } from '#/server/trash.server'
import { setTodoDone } from '#/server/todos.server'
import fs from 'node:fs'
import path from 'node:path'
import { listJobs } from '#/server/jobs.server'
import { moveFolderTo, moveNoteTo } from '#/server/note-actions.server'
import { beforeEach, expect, it, vi } from 'vitest'
import { db, ROOT } from '#/server/db.server'
import { deleteAgent, editAgent, listAgentInfo, moveJob, pauseJob, syncAgentAuthors } from '#/server/agents.server'
import { acceptProject, createProject, deleteProject, relinkProjectFolder, renewProjectAgent, setProjectOverview, updateProject, projectLinks, setProjectArchive, setProjectMemory, setProjectSidebar } from '#/server/projects.server'
import { projectChannel, projectInstructions } from '#/lib/projects'
import { projectProposal } from '#/server/project-proposal.server'
import { createSection, deleteSection, orderSections, panelSections, sections } from '#/server/sections.server'
import { NOTES_DIR, refresh, trashFolder, trashNote } from '#/server/notes.server'
import { dmContext } from '#/server/dm.server'
import { read, vault } from './helpers'

// Each change runs bin/agent, a few times in some tests: over 5 s on a slow computer (GitHub's).
vi.setConfig({ testTimeout: 30_000 })

const input = { name: 'Garden', icon: '🌱', existing: '', description: 'Grow herbs', instructions: projectInstructions, write: true, remember: true }

beforeEach(() => {
  db.exec('DELETE FROM projects; DELETE FROM sections')
  vault({ 'Work/Plan': 'old', 'Work/Readme': 'Keep this' })
})

it('creates a project with an agent, overview and folder, independent of the sidebar', async () => {
  const { section, channel, overview } = await createProject(input)
  expect(read(overview)).toContain('Grow herbs')
  expect(sections()).toEqual([{ id: section, name: '🌱 Garden', items: [
    { kind: 'channel', ref: channel }, { kind: 'note', ref: overview }, { kind: 'folder', ref: 'Projects/Garden' }, { kind: 'note', ref: 'Projects/Garden/Memory' },
  ] }])
  const agent = (await listAgentInfo()).agents.find((a) => 'dm-' + a.id === channel)
  expect(agent?.dm).toMatchObject({ web: true, all_notes: false, reads: 'Projects/Garden/', writes: 'Projects/Garden/' })
  expect(await dmContext(channel)).toContain(overview + '.md')
  deleteSection(section)
  expect(projectChannel(projectLinks(), 'Projects/Garden/Beds/Plan')).toBe(channel)
  expect(projectChannel(projectLinks(), 'Projects/Gardening/Plan')).toBeUndefined()
  await expect(createProject(input)).rejects.toThrow(/already/)
})

it('adopts an existing folder read-only and keeps its README', async () => {
  const { overview, channel } = await createProject({ ...input, name: 'Desk', existing: 'Work', write: false })
  expect(overview).toBe('Work/Readme')
  expect(read(overview)).toBe('Keep this')
  expect(read('Work/Plan')).toBe('old')
  const agent = (await listAgentInfo()).agents.find((a) => 'dm-' + a.id === channel)
  expect(agent?.dm).toMatchObject({ all_notes: false, reads: 'Work/', writes: '' })
})

it('rejects invalid folder selections before making anything', async () => {
  for (const existing of ['/', '../Work', 'Missing', '{daily}']) await expect(createProject({ ...input, existing })).rejects.toThrow()
  expect(sections()).toEqual([])
})

it('creates an overview when adopting a folder without one and leaves its notes in place', async () => {
  vault({ 'Garden/Seeds': 'Basil' })
  const { overview } = await createProject({ ...input, existing: 'Garden', name: 'Plants' })
  expect(read(overview)).toContain('Grow herbs')
  expect(read('Garden/Seeds')).toBe('Basil')
})

it('moves a project with its parent and tracks a renamed overview without widening access', async () => {
  const { channel, overview } = await createProject({ ...input, name: 'Yard', write: false })
  moveNoteTo(overview, 'Projects/Yard', 'Start')
  await moveFolderTo('Projects', '🌿 Outside')
  await moveFolderTo('🌿 Outside/Yard', 'Outside/Herbs')
  const agent = (await listAgentInfo()).agents.find((a) => 'dm-' + a.id === channel)!
  expect(agent.dm).toMatchObject({ all_notes: false, reads: 'Outside/Herbs/', writes: '' })
  expect(agent.soul).toContain('The project folder is Outside/Herbs.')
  expect(await dmContext(channel)).toContain('Outside/Herbs/Start.md')
  expect(projectChannel(projectLinks(), 'Outside/Herbs/Start')).toBe(channel)
  expect(sections()[0].items.map((i) => i.ref)).toEqual([channel, 'Outside/Herbs/Start', 'Outside/Herbs'])
  expect(() => moveNoteTo('Outside/Herbs/Start', 'Work', 'Start')).toThrow(/overview/)
  await expect(moveFolderTo('Outside/Herbs', 'Work')).rejects.toThrow(/already/)
  expect(read('Outside/Herbs/Start')).toContain('Grow herbs')
})

it('archives a section intact and resumes only jobs paused by archiving', async () => {
  const { channel, overview } = await createProject({ ...input, name: 'Season' })
  for (const name of ['spring', 'summer']) {
    const dir = path.join(ROOT, 'jobs', name)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'job.toml'), 'label = "' + name + '"\nagent = "season"\nschedule = ["08:00"]\npaused = ' + (name === 'summer') + '\n[rules]\nweb = false\nread = ["job"]\n')
    fs.writeFileSync(path.join(dir, 'prompt.md'), 'Check the garden.\n')
  }
  const { id } = projectLinks()[0]
  const threadId = postMessage({ channel: 'reports', author: 'spring', body: 'Spring report' })
  postMessage({ channel: 'reports', threadId, author: 'me', body: 'What about tulips?' })
  expect((await projectHome(id, 'tulips'))?.conversations.rows).toMatchObject([{ channel: 'reports', id: threadId }])
  postMessage({ channel: 'reports', author: 'spring', body: 'Nobody answered this' })
  postMessage({ channel: 'reports', author: 'someone-else', body: 'Not the project’s' })
  expect((await projectHome(id))?.posts.map((p) => p.last)).toEqual(['Nobody answered this', 'Spring report'])
  const before = sections()
  const paused = async () => (await listJobs()).jobs.filter((j) => j.paused).map((j) => j.name).sort()
  await setProjectArchive(id, true)
  await setProjectArchive(id, true)
  expect(sections()).toEqual([])
  expect(read(overview)).toContain('Grow herbs')
  expect(projectChannel(projectLinks(), overview)).toBeUndefined()
  expect(await paused()).toEqual(['spring', 'summer'])
  await setProjectArchive(id, false)
  expect(sections()).toEqual(before)
  expect(projectChannel(projectLinks(), overview)).toBe(channel)
  expect(await paused()).toEqual(['summer'])
})

it('rolls back earlier agents when a job still needs the old folder', async () => {
  const first = await createProject({ ...input, name: 'Orchard' })
  const second = await createProject({ ...input, name: 'Beds' })
  const dir = path.join(ROOT, 'jobs', 'water')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'job.toml'), 'label = "Water"\nagent = "beds"\n[rules]\nweb = false\nread = ["""notes:Projects/Beds"""]\n')
  fs.writeFileSync(path.join(dir, 'prompt.md'), 'Check the beds.\n')
  await expect(moveFolderTo('Projects', 'Outside')).rejects.toThrow(/change its job.toml first/)
  const { agents } = await listAgentInfo()
  for (const p of [first, second]) {
    const folder = path.dirname(p.overview)
    expect(agents.find((a) => 'dm-' + a.id === p.channel)?.dm?.reads).toBe(folder + '/')
    expect(read(p.overview)).toContain('Grow herbs')
    expect(projectChannel(projectLinks(), p.overview)).toBe(p.channel)
  }
})

it('hides the shortcut independently of project activity and preserves the section across archive', async () => {
  const { channel, overview } = await createProject({ ...input, name: 'Roma', sidebar: false })
  const { id } = projectLinks()[0]
  expect(sections()).toEqual([])
  expect(projectChannel(projectLinks(), overview)).toBe(channel)
  setProjectSidebar(id, true)
  const before = sections()
  expect(before).toHaveLength(1)
  setProjectSidebar(id, false)
  expect(projectLinks()[0]).toMatchObject({ sidebar: 0, archived: 0 })
  await setProjectArchive(id, true)
  await setProjectArchive(id, false)
  expect(sections()).toEqual([])
  setProjectSidebar(id, true)
  expect(sections()).toEqual(before)
})

it('uses a separate memory note, notices edits and respects the switch, moves and mentions', async () => {
  vault({ 'Kitchen/Memory': 'My own writing' })
  const { channel, memory } = await createProject({ ...input, name: 'Cooking', existing: 'Kitchen' })
  expect(memory).toBe('Kitchen/Memory 2')
  expect(read('Kitchen/Memory')).toBe('My own writing')
  const { id } = projectLinks()[0]
  const before = await dmContext(channel)
  expect(before).toContain('Kitchen/Memory 2.md')
  expect(await dmContext(channel, true)).not.toContain('Kitchen/Memory 2.md')
  moveNoteTo(memory!, 'Kitchen/Notes', 'Decisions')
  await moveFolderTo('Kitchen', 'Recipes')
  const updated = await dmContext(channel)
  expect(updated).toContain('Recipes/Notes/Decisions.md')
  const note = 'Recipes/Notes/Decisions'
  const { saveNote, readNoteFile, hashOf } = await import('#/server/notes.server')
  const current = readNoteFile(note)!
  saveNote(note, 'Only seasonal ingredients', hashOf(current))
  const edited = await dmContext(channel)
  expect(edited).not.toEqual(updated)
  expect(edited).not.toContain('Only seasonal ingredients')
  await setProjectMemory(id, false)
  expect(await dmContext(channel)).not.toContain('Recipes/Notes/Decisions.md')
  expect(read(note)).toBe('Only seasonal ingredients')
  await setProjectMemory(id, true)
  expect(await dmContext(channel)).toBe(edited)
})

it('asks before changing the overview, with memory on or off, and when named elsewhere', async () => {
  for (const remember of [true, false]) {
    const { channel, overview } = await createProject({ ...input, name: remember ? 'Shed' : 'Porch', remember })
    for (const mention of [false, true])
      expect(await dmContext(channel, mention)).toContain('Change the project overview (' + overview + '.md) only when I ask')
  }
})

it('does not make or enable memory for a read-only agent', async () => {
  const { channel, memory } = await createProject({ ...input, name: 'No edits', write: false })
  expect(memory).toBeNull()
  expect(await dmContext(channel)).toContain('Automatic project memory is off')
  expect(await dmContext(channel)).not.toContain('Change the project overview')
  await expect(setProjectMemory(projectLinks()[0].id, true)).rejects.toThrow(/permission/)
})

it('shows only this folder’s open tasks and changes the source checkbox', async () => {
  vault({ 'Yard/README': '# Seeds', 'Yard/Beds/Plan': '- [ ] Sow basil\n- [x] Get pots', 'Yardwork/Plan': '- [ ] Outside' })
  const { id } = await createProject({ ...input, name: 'Yard', existing: 'Yard', remember: false })
  const home = (await projectHome(id))!
  expect(home.overview).toContain('Seeds')
  expect(home.notes.map((n) => n.id).sort()).toEqual(['Yard/Beds/Plan', 'Yard/README'])
  expect(home.todos.map((t) => t.text)).toEqual(['Sow basil'])
  const task = home.todos[0]
  setTodoDone(task.noteId, task.line, task.raw, true)
  expect(read(task.noteId)).toContain('[x] Sow basil')
  expect((await projectHome(id))?.todos).toEqual([])
})

it('finds earlier replies without including hidden messages or other chats', async () => {
  const { id, channel } = await createProject({ ...input, name: 'Seeds' })
  const threadId = postMessage({ channel, body: 'Starting', author: 'me' })
  postMessage({ channel, body: 'Marigolds', threadId })
  postMessage({ channel, body: 'Last reply', threadId, author: 'me' })
  const hidden = postMessage({ channel, body: 'Marigolds hidden', author: 'me' })
  db.prepare('UPDATE messages SET hidden_at = 1 WHERE id = ?').run(hidden)
  postMessage({ channel: 'other-chat', body: 'Marigolds outside', author: 'me' })
  postMessage({ channel, body: 'Unanswered', author: 'me' })
  expect((await projectHome(id, '', 1))?.conversations.more).toBe(true)
  expect((await projectHome(id, 'marig'))?.conversations.rows).toMatchObject([{ id: threadId, channel, replies: 2, last: 'Last reply' }])
})

it('edits the agent and section, preserves the README and detects stale settings', async () => {
  const { id, overview } = await createProject({ ...input, name: 'Flowers', web: false })
  const original = read(overview)
  const settings = (await projectHome(id))!.settings!
  expect(settings).toMatchObject({ description: input.description, instructions: input.instructions, write: true, web: false })
  const changes = { ...settings, name: 'Roses', instructions: 'Be brief.', write: false, web: true }
  await updateProject(changes)
  const home = (await projectHome(id))!
  expect(home.settings).toMatchObject({ name: 'Roses', instructions: 'Be brief.', write: false, web: true })
  expect(home.access).toMatchObject({ writes: '', reads: 'Projects/Flowers/', web: true })
  expect(home.project.remember).toBe(0)
  expect(sections()[0].name).toContain('Roses')
  expect(read(overview)).toBe(original)
  await expect(updateProject(settings)).rejects.toThrow(/Reload/)
})

it('keeps Nocha separate from a same-named project and moves references on rename', async () => {
  const { id, channel } = await createProject({ ...input, name: 'Nocha' })
  expect(channel).toBe('dm-nocha-2')
  const first = (await projectHome(id))!
  expect(first.settings?.agentName).toBe('nocha-2')
  const message = postMessage({ channel, body: 'Private project conversation', author: 'me' })
  const other = postMessage({ channel: 'dm-nocha', body: 'Default conversation', author: 'me' })
  const settings = first.settings!
  await expect(updateProject({ ...settings, agentName: 'nocha' })).rejects.toThrow(/default agent/)
  await updateProject({ ...settings, agentName: 'nocha-dev' })
  const renamed = (await projectHome(id))!
  expect(renamed.settings).toMatchObject({ name: 'Nocha', agentName: 'nocha-dev' })
  expect(renamed.project.channel).toBe('dm-nocha-dev')
  expect(renamed.conversations.rows.map((r) => r.id)).toEqual([message])
  expect(sections()[0].items).toContainEqual({ kind: 'channel', ref: 'dm-nocha-dev' })
  expect(db.prepare('SELECT channel_id FROM messages WHERE id=?').pluck().get(other)).toBe('dm-nocha')
  expect(renamed.access?.writes).toBe('Projects/Nocha/')
  expect((await listAgentInfo()).agents.every((a) => a.label === a.id)).toBe(true)
})

it('resolves independent, stable references and only sends requested overview locations', async () => {
  const text = 'Read /:city-guide.'
  expect(renderMarkdown(text)).not.toContain('place-link')
  const { id } = await createProject({ ...input, name: 'City Guide', existing: 'Work' })
  const other = await createProject({ ...input, name: 'City Guide' })
  expect(renderMarkdown(text)).toContain('href="/projects/' + id + '" class="place-link" data-place="/:city-guide">/:city-guide</a>.')
  expect(renderMarkdown('/:city-guide-2')).toContain('href="/projects/' + other.id + '"')
  expect(renderMarkdown('`/:city-guide` [/:city-guide](https://example.com) /:city-guides')).not.toContain('place-link')
  const settings = (await projectHome(id))!.settings!
  await updateProject({ ...settings, name: 'Stockholm', agentName: 'stockholm-guide' })
  await moveFolderTo('Work', 'Travel')
  expect(renderMarkdown(text)).toContain('href="/projects/' + id + '"')
  expect(referencedProjects('> /:city-guide\n`/:city-guide-2` [[/:city-guide]] /:missing')).toBeUndefined()
  setLauncher(async () => {})
  try {
    const reply = await askClaude('Compare /:city-guide and /:CITY-GUIDE.\n> /:city-guide-2')
    expect(reply.error).toBeNull()
    const spec = JSON.parse(fs.readFileSync(path.join(REPLIES_DIR(), reply.id + '.json'), 'utf8'))
    expect(spec.channel).toBe('dm-nocha')
    expect(spec.projects).toEqual([{ ref: 'city-guide', overview: 'Travel/Readme' }])
    expect(JSON.stringify(spec)).not.toContain('Keep this')
  } finally {
    clearRuns()
  }
  await setProjectArchive(id, true)
  expect(renderMarkdown(text)).toContain('href="/projects/' + id + '"')
})

const jobToml = (name: string) => fs.readFileSync(path.join(ROOT, 'jobs', name, 'job.toml'), 'utf8')

it('moves a project with the jobs its proposal made, and puts both back when another one can’t move', async () => {
  await acceptProject(projectProposal({
    do: 'propose-project', name: 'Apiary', icon: '🐝', agentName: 'apiary', description: 'Bees', instructions: 'Help', write: true, remember: false,
    overview: 'Hives', jobs: [{ label: 'Hive review', schedule: ['Sun 09:00'], prompt: 'Look at the hives' }],
  }))
  await moveFolderTo('Projects/Apiary', 'Projects/Bees')
  expect(jobToml('hive-review')).toContain('"notes:Projects/Bees"')
  const { jobs, errors } = await listJobs()
  expect(errors['hive-review']).toBeUndefined()
  expect(jobs.find((j) => j.name === 'hive-review')?.rules.read).toContain('notes:Projects/Bees')

  // Shorter than Bees, so its agent is changed after: what's written like this isn't moved, and no longer fits.
  await createProject({ ...input, name: 'Ivy' })
  const dir = path.join(ROOT, 'jobs', 'ivy-check')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'job.toml'), 'label = "Ivy"\nagent = "ivy"\n[rules]\nweb = false\nread = ["""notes:Projects/Ivy"""]\n')
  fs.writeFileSync(path.join(dir, 'prompt.md'), 'Check.\n')
  await expect(moveFolderTo('Projects', 'Elsewhere')).rejects.toThrow(/change its job.toml first/)
  expect(jobToml('hive-review')).toContain('"notes:Projects/Bees"')
  const agent = (await listAgentInfo()).agents.find((a) => a.id === 'apiary')
  expect(agent?.dm?.reads).toBe('Projects/Bees/')
  fs.rmSync(dir, { recursive: true })
})

it('keeps a project while its agent’s file doesn’t read', async () => {
  const { id, channel } = await createProject({ ...input, name: 'Typo' })
  const file = path.join(ROOT, 'agents', channel.slice(3), 'agent.toml')
  const was = fs.readFileSync(file, 'utf8')
  fs.writeFileSync(file, was + 'broken = [\n')
  await syncAgentAuthors()
  expect(projectLinks().map((p) => p.id)).toEqual([id])
  fs.writeFileSync(file, was)
  await syncAgentAuthors()
  expect((await projectHome(id))?.settings?.name).toBe('Typo')
})

it('deletes a project, also without its agent or folder, and the folder can have another', async () => {
  const first = await createProject({ ...input, name: 'Pond' })
  await deleteAgent(first.channel.slice(3))
  expect(projectLinks()).toHaveLength(1)
  await deleteProject(first.id)
  expect(projectLinks()).toEqual([])
  expect(sections()).toEqual([])
  expect(read(first.overview)).toContain('Grow herbs')
  expect(db.prepare('SELECT 1 FROM channels WHERE id = ?').get(first.channel)).toBeUndefined()
  const second = await createProject({ ...input, name: 'Pond', existing: 'Projects/Pond' })
  trashFolder('Projects/Pond')
  await expect(createProject({ ...input, name: 'Pond' })).rejects.toThrow(/delete it under Projects/)
  await deleteProject(second.id)
  expect((await listAgentInfo()).agents.some((a) => 'dm-' + a.id === second.channel)).toBe(true)
  await createProject({ ...input, name: 'Pond' })
  await expect(deleteProject(second.id)).rejects.toThrow(/gone/)
})

it('keeps a hidden project’s place when the other sections are put in order', async () => {
  const { id, section } = await createProject({ ...input, name: 'Hedge' })
  const [b, c] = [createSection('B'), createSection('C')]
  orderSections([section, b, c])
  setProjectSidebar(id, false)
  orderSections([c, b])
  setProjectSidebar(id, true)
  expect(panelSections().slice(0, 3)).toEqual([section, c, b])
  expect(sections().map((s) => s.id)).toEqual([section, c, b])
})

it('follows a renamed overview and takes its folder from where it was moved outside Nocha', async () => {
  const { id, channel, section } = await createProject({ ...input, name: 'Meadow' })
  await acceptProject(projectProposal({
    do: 'propose-project', name: 'Hayfield', icon: '🌾', agentName: 'hayfield', description: 'Hay', instructions: 'Help', write: true, remember: false,
    overview: 'Hay', jobs: [{ label: 'Hay review', schedule: ['Sun 09:00'], prompt: 'Look' }],
  }))
  const at = (p: string) => path.join(NOTES_DIR, p)
  refresh({ force: true })
  fs.appendFileSync(at('Projects/Meadow/README.md'), 'Only here.\n')
  refresh({ force: true })
  fs.renameSync(at('Projects/Meadow/README.md'), at('Projects/Meadow/Start.md'))
  refresh({ force: true })
  expect(projectLinks().find((p) => p.id === id)?.overview).toBe('Projects/Meadow/Start')
  await expect(relinkProjectFolder(id, 'Work')).rejects.toThrow(/still there/)

  fs.renameSync(at('Projects/Meadow'), at('Outside'))
  refresh({ force: true })
  expect((await projectHome(id))?.problems).toEqual({ folderGone: true, moved: 'Outside' })
  await expect(relinkProjectFolder(id, 'Projects/Hayfield')).rejects.toThrow(/already has/)
  await relinkProjectFolder(id, 'Outside')
  const home = (await projectHome(id))!
  expect(home.project).toMatchObject({ folder: 'Outside', overview: 'Outside/Start', memory: 'Outside/Memory', remember: 1, channel })
  expect(home.problems.folderGone).toBe(false)
  expect(home.access).toMatchObject({ reads: 'Outside/', writes: 'Outside/' })
  expect(home.settings).toMatchObject({ custom: false, instructions: input.instructions })
  expect(sections().find((s) => s.id === section)?.items.map((i) => i.ref)).toEqual([channel, 'Outside/Start', 'Outside', 'Outside/Memory'])

  const hay = projectLinks().find((p) => p.name === 'Hayfield')!
  fs.renameSync(at('Projects/Hayfield'), at('Hay'))
  await relinkProjectFolder(hay.id, 'Hay')
  expect(jobToml('hay-review')).toContain('"notes:Hay"')
})

it('chooses another overview only from the project’s folder', async () => {
  const { id, section, overview, memory } = await createProject({ ...input, name: 'Terrace', existing: 'Work' })
  await expect(setProjectOverview(id, 'Projects/Other')).rejects.toThrow(/project folder/)
  await expect(setProjectOverview(id, memory!)).rejects.toThrow(/memory/)
  await setProjectOverview(id, 'Work/Plan')
  expect(projectLinks()[0].overview).toBe('Work/Plan')
  const refs = sections().find((s) => s.id === section)!.items.map((i) => i.ref)
  expect(refs).toContain('Work/Plan')
  expect(refs).not.toContain(overview)
})

it('moves a project without its agent, then makes the agent again with its conversations and no more access', async () => {
  const { id, channel } = await createProject({ ...input, name: 'Canal', remember: false })
  const thread = postMessage({ channel, body: 'Before', author: 'me' })
  await expect(renewProjectAgent(id)).rejects.toThrow(/has its agent/)
  await deleteAgent(channel.slice(3))
  expect(projectChannel(projectLinks(), 'Projects/Canal/README')).toBeUndefined()
  await moveFolderTo('Projects/Canal', 'Canal')
  await renewProjectAgent(id)
  const home = (await projectHome(id))!
  expect(home.project).toMatchObject({ channel, folder: 'Canal' })
  expect(home.project.agentGone).toBeUndefined()
  expect(home.access).toMatchObject({ web: false, all_notes: false, reads: 'Canal/', writes: '' })
  expect(home.conversations.rows.map((r) => r.id)).toEqual([thread])
  expect(projectChannel(projectLinks(), 'Canal/README')).toBe(channel)
})

it('keeps opening lines changed on the Agents page as they are', async () => {
  const { id, channel } = await createProject({ ...input, name: 'Attic' })
  const agent = channel.slice(3)
  const soul = async () => (await listAgentInfo()).agents.find((a) => a.id === agent)!.soul
  const mine = (await soul()).replace('You work with me on Attic.', 'You help me clear the attic.')
  await editAgent(agent, { soul: mine })
  const settings = (await projectHome(id))!.settings!
  expect(settings).toMatchObject({ custom: true, instructions: mine })
  await updateProject({ ...settings, icon: '🏠' })
  expect(await soul()).toBe(mine)
  await updateProject({ ...(await projectHome(id))!.settings!, instructions: '' })
  expect((await projectHome(id))!.settings).toMatchObject({ custom: false, instructions: '' })
})

it('pauses jobs given to an archived project’s agent, leaves one I resume, and restores one that moved', async () => {
  const { id, channel } = await createProject({ ...input, name: 'Quarry' })
  const agent = channel.slice(3)
  const job = (name: string, extra = '') => {
    const dir = path.join(ROOT, 'jobs', name)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'job.toml'), 'label = "' + name + '"\nagent = "' + agent + '"\nschedule = ["08:00"]\n' + extra + '[rules]\nweb = false\nread = ["job"]\n')
    fs.writeFileSync(path.join(dir, 'prompt.md'), 'Check.\n')
  }
  const paused = async () => Object.fromEntries((await listJobs()).jobs.filter((j) => j.name.startsWith('q-')).map((j) => [j.name, j.paused]))
  job('q-stays')
  job('q-moves')
  job('q-broken', 'oops = [\n')
  await setProjectArchive(id, true)
  expect(await paused()).toEqual({ 'q-stays': true, 'q-moves': true })
  job('q-new')
  job('q-off', 'paused = true\n')
  job('q-broken')
  await Promise.all([syncAgentAuthors(), syncAgentAuthors()])
  expect(await paused()).toEqual({ 'q-stays': true, 'q-moves': true, 'q-new': true, 'q-off': true, 'q-broken': true })
  await pauseJob('q-stays', false)
  await moveJob('q-moves', 'nocha')
  expect(await paused()).toMatchObject({ 'q-stays': false, 'q-moves': true })
  await setProjectArchive(id, false)
  expect(await paused()).toEqual({ 'q-stays': false, 'q-moves': false, 'q-new': false, 'q-off': true, 'q-broken': false })
})

it('restores a project archived before its other jobs were noted', async () => {
  const { id, channel } = await createProject({ ...input, name: 'Older' })
  const dir = path.join(ROOT, 'jobs', 'older-job')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'job.toml'), 'label = "Older"\nagent = "' + channel.slice(3) + '"\npaused = true\n[rules]\nweb = false\nread = ["job"]\n')
  fs.writeFileSync(path.join(dir, 'prompt.md'), 'Check.\n')
  db.prepare('UPDATE projects SET archived_jobs = ? WHERE id = ?').run('["older-job"]', id)
  await syncAgentAuthors()
  await setProjectArchive(id, false)
  expect((await listJobs()).jobs.find((j) => j.name === 'older-job')?.paused).toBe(false)
})

it('shows memory as on only while its note is there and the agent may write it', async () => {
  const { id, channel, memory } = await createProject({ ...input, name: 'Loft' })
  const on = () => projectLinks().find((p) => p.id === id)!.remember
  expect(on()).toBe(1)
  const gone = trashNote(memory!)!
  expect(on()).toBe(0)
  restoreTrashed(gone)
  expect(on()).toBe(1)
  const { id: agent, limits } = (await listAgentInfo()).agents.find((a) => 'dm-' + a.id === channel)!
  await editAgent(agent, { limits: { ...limits!, write: ['job'] } })
  expect(on()).toBe(0)
  await editAgent(agent, { limits: limits! })
  expect(on()).toBe(1)
  await moveFolderTo('Projects/Loft', 'Loft')
  expect(on()).toBe(1)
})

it('moves folders a project’s agent was given besides its own', async () => {
  vault({ 'Top/Shared/Ref': 'x', 'Top/Plot/Plan': 'y', 'Far/Plan': 'z' })
  const give = async (channel: string) => {
    const { id, limits } = (await listAgentInfo()).agents.find((a) => 'dm-' + a.id === channel)!
    await editAgent(id, { limits: { ...limits!, read: [...limits!.read, 'notes:Top/Shared'] } })
  }
  const reads = async (channel: string) => (await listAgentInfo()).agents.find((a) => 'dm-' + a.id === channel)!.dm!.reads
  const inside = await createProject({ ...input, name: 'Plot', existing: 'Top/Plot' })
  const far = await createProject({ ...input, name: 'Far', existing: 'Far' })
  await give(inside.channel)
  await give(far.channel)
  await moveFolderTo('Top', 'New')
  expect(await reads(inside.channel)).toBe('New/Plot/, New/Shared/')
  expect(await reads(far.channel)).toBe('Far/, New/Shared/')
  expect((await projectHome(inside.id))!.settings!.custom).toBe(false)
  await moveFolderTo('New/Shared', 'Shared')
  expect(await reads(inside.channel)).toBe('New/Plot/, Shared/')
  expect(await reads(far.channel)).toBe('Far/, Shared/')
})

it('puts a new project in the projects folder already there, whatever its letters', async () => {
  vault({ 'projects/Old/Plan': 'x' })
  expect((await createProject({ ...input, name: 'Case' })).overview).toBe('projects/Case/README')
  const plan = projectProposal({ do: 'propose-project', name: 'Cased', icon: '📁', agentName: 'cased', description: 'D', instructions: 'I', write: true, remember: false, overview: 'O', notes: [{ title: 'Log', body: 'L' }] })
  expect(plan.review).toContain('projects/Cased')
  await acceptProject(plan)
  expect(read('projects/Cased/Log')).toContain('L')
  expect(fs.readdirSync(NOTES_DIR)).not.toContain('Projects')
})

it('gives a deleted project’s reference only to its own folder again', async () => {
  const ref = (id: number) => projectLinks().find((p) => p.id === id)!.ref
  const first = await createProject({ ...input, name: 'Harbor' })
  await deleteProject(first.id)
  const other = await createProject({ ...input, name: 'Harbor', existing: 'Work' })
  expect(ref(other.id)).toBe('harbor-2')
  const again = await createProject({ ...input, name: 'Harbor', existing: 'Projects/Harbor' })
  expect(ref(again.id)).toBe('harbor')
})
