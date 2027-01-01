import fs from 'node:fs'
import path from 'node:path'
import { agentOfDm, dmChannelOf } from '#/lib/dm'
import { errorText } from '#/lib/errors'
import { notify } from './bus.server'
import type { projectProposal } from './project-proposal.server'
import { reachOf } from '#/lib/ask-note'
import { lastEmoji } from '#/lib/section-icon'
import { projectInstructions, projectsFolder } from '#/lib/projects'
import type { ProjectInput, ProjectLink, ProjectSettings } from '#/lib/projects'
import { GONE_REFS, ROOT, db, freeProjectRef, goneRefs, stmt } from './db.server'
import { nameNow } from './note-moves.server'
import { renameFolderStars, renameNoteStar } from './stars.server'
import { agentDms, archivedJobs, deleteAgent, editAgent, listAgentInfo, newAgent, pauseJob, syncAgentAuthors } from './agents.server'
import type { AgentInfo } from './agents.server'
import { clearJobsCache, listJobs } from './jobs.server'
import { store } from './settings.server'
import { createSection, renameSection, setInSection } from './sections.server'
import { NOTES_DIR, channelAround, checkFolder, checkFolderMove, checkInVault, checkTitle, createNote, fileOf, folders, hashOf, refresh } from './notes.server'

const agentGone = (channel: string) => !fs.existsSync(path.join(ROOT, 'agents', agentOfDm(channel) ?? '', 'agent.toml'))

export const projectLinks = () => (stmt(
  `SELECT id, ref, name, folder, channel, memory, remember, overview, in_sidebar AND section_id IS NOT NULL AS sidebar,
          section_id AS section, archived_jobs IS NOT NULL AS archived
     FROM projects ORDER BY length(folder) DESC`,
).all() as ProjectLink[]).map((p) => ({ ...p, remember: Number(remembers(p)), ...(agentGone(p.channel) && { agentGone: true }) }))

/** Whether memory really is on: its note is there, and the agent may write it (as of the last sync; not asked yet: taken as so). */
function remembers({ remember, memory, channel }: ProjectLink) {
  if (!remember || !memory || !fs.existsSync(fileOf(memory))) return false
  const dm = agentDms()[channel]
  return dm === undefined || reachOf(dm, memory).writes
}

// A folder being adopted can already have an unrelated Memory.md. Give the agent its own note.
function newMemory(folder: string, section: number | null) {
  const dir = path.join(NOTES_DIR, folder)
  checkInVault(dir)
  const taken = new Set(fs.readdirSync(dir).map((f) => f.toLowerCase()))
  let title = 'Memory'
  for (let n = 2; taken.has(title.toLowerCase() + '.md'); n++) title = 'Memory ' + n
  const memory = createNote(folder + '/' + title, '# Project memory\n\n## Decisions\n\n## Preferences and constraints\n')
  if (section) setInSection(section, { kind: 'note', ref: memory }, true)
  return memory
}

export async function setProjectMemory(id: number, enabled: boolean) {
  const p = projectLinks().find((item) => item.id === id)
  if (!p || p.archived) throw new Error('Choose an active project.')
  if (changing.has(p.channel)) throw new Error('This project is already changing.')
  changing.add(p.channel)
  try {
    if (enabled) {
      const { agents } = await listAgentInfo()
      const dm = agents.find((a) => dmChannelOf(a.id) === p.channel)?.dm
      if (!dm || !reachOf(dm, p.memory ?? p.folder + '/Memory').writes)
        throw new Error('Automatic memory needs project editing permission. Check the agent’s limits.')
    }
    db.transaction(() => {
      const current = projectLinks().find((item) => item.id === id)
      if (!current || current.folder !== p.folder || current.memory !== p.memory) throw new Error('The project changed. Try again.')
      const memory = enabled && (!p.memory || !refresh().has(p.memory)) ? newMemory(p.folder, current.section) : p.memory
      stmt('UPDATE projects SET memory = ?, remember = ? WHERE id = ?').run(memory, Number(enabled), id)
    })()
  } finally {
    changing.delete(p.channel)
  }
}

const creating = new Set<string>()

export async function createProject(input: ProjectInput, overviewText?: string) {
  const name = checkTitle(input.name)
  const icon = lastEmoji(input.icon) || '📁'
  const description = input.description.trim()
  const instructions = input.instructions.trim()
  const folder = input.existing ? checkFolder(input.existing) : projectsFolder(folders()) + '/' + name
  if (!folder || /[{}\r\n\0]/.test(folder + name) || name.length > 40 || description.length > 2000 || instructions.length > 3000 || folder.length > 500)
    throw new Error('Check the project name, folder and instructions.')
  const key = folder.toLowerCase()
  if (creating.has(key) || projectLinks().some((p) => p.folder.toLowerCase() === key)) throw new Error('That folder already has a project. Open or delete it under Projects.')
  const dir = path.join(NOTES_DIR, folder)
  function checkLocation() {
    refresh({ force: true })
    checkInVault(dir)
    if (!input.existing) checkInVault(path.dirname(dir))
    if (channelAround(folder)) throw new Error('Choose a notes folder outside a channel.')
    if (input.existing) {
      if (!folders().includes(folder) || !fs.statSync(dir).isDirectory()) throw new Error('Choose an existing folder.')
    } else if (fs.existsSync(dir) || folders().some((f) => f.toLowerCase() === key)) {
      throw new Error('This folder exists. Choose it under Existing folder to keep its notes.')
    }
    const old = input.existing && fs.readdirSync(dir).find((f) => f.toLowerCase() === 'readme.md')
    if (old && (!fs.lstatSync(path.join(dir, old)).isFile() || !old.endsWith('.md')))
      throw new Error('The existing README must be a regular Markdown file ending in .md.')
    const overview = folder + '/' + (old ? old.slice(0, -3) : 'README')
    checkInVault(fileOf(overview))
    return { old, overview }
  }
  checkLocation()
  creating.add(key)
  let agent: string | undefined
  try {
    const place = 'notes:' + folder
    const made = await newAgent({
      label: input.agentName ?? name, icon, dm: 'folders', about: 'Project assistant for ' + name,
      soul: projectSoul(name, folder, description, instructions),
      limits: { web: input.web === undefined || input.web === true, agents: false, shell: false, commands: [], read: ['job', place], write: input.write === true ? ['job', place] : ['job'] },
    })
    agent = made.id
    const channel = dmChannelOf(agent)
    // The agent command ran asynchronously. Check again before touching any notes.
    const { old, overview } = checkLocation()
    return db.transaction(() => {
      const section = createSection(icon + ' ' + name, { kind: 'channel', ref: channel })
      setInSection(section, { kind: 'note', ref: overview }, true)
      setInSection(section, { kind: 'folder', ref: folder }, true)
      stmt('INSERT INTO projects (name, folder, overview, channel, section_id, description, ref) VALUES (?, ?, ?, ?, ?, ?, ?)').run(name, folder, overview, channel, section, description, freeProjectRef(db, name, folder))
      if (!old) createNote(overview, ['# ' + name, description, overviewText || '## Goals\n\n## Current priorities\n\n## Decisions\n\n## Open questions\n\n## Key notes'].filter(Boolean).join('\n\n') + '\n')
      const memory = input.write === true && input.remember === true ? newMemory(folder, section) : null
      stmt('UPDATE projects SET memory = ?, remember = ?, in_sidebar = ? WHERE channel = ?').run(memory, Number(!!memory), Number(input.sidebar !== false), channel)
      return { id: stmt('SELECT id FROM projects WHERE channel = ?', true).get(channel) as number, section, channel, overview, memory }
    })()
  } catch (error) {
    if (agent) await deleteAgent(agent)
    throw error
  } finally {
    creating.delete(key)
  }
}

// A parent can hold several projects. Only move their named grants, and those of their agents' jobs.
// bin/agent checks that the jobs still fit, and can veto the move before any notes move.
const changing = new Set<string>()

// Each command commits in the same data repository. Undo in sequence even if one command fails.
async function rollBack(steps: (() => Promise<unknown>)[], cause: unknown) {
  let failed = false
  for (const step of steps.reverse()) {
    try {
      await step()
    } catch {
      failed = true
    }
  }
  if (failed) throw new Error('Some changes could not be undone. Check permissions and paused jobs on the Agents page.', { cause })
}

const within = (place: string, folder: string) => place === 'notes:' + folder || place.startsWith('notes:' + folder + '/')

/** Gives the project's agent, and its jobs, the folder `to` in place of `from`, and those in it. Returns how to undo it. */
async function moveGrants(agent: AgentInfo, from: string, to: string, folder = from) {
  const { limits, soul } = agent
  if (!limits) throw new Error('Check the agent for ' + from + ' before moving it.')
  const grant = (place: string) => within(place, from) ? 'notes:' + to + place.slice(6 + from.length) : place
  const next = folder === from || folder.startsWith(from + '/') ? to + folder.slice(from.length) : folder
  const updated = { ...limits, read: limits.read.map(grant), write: limits.write.map(grant) }
  const updatedSoul = soul.replace('The project folder is ' + folder + '.', () => 'The project folder is ' + next + '.')
  await editAgent(agent.id, { limits: updated, soul: updatedSoul, moved: { from, to } })
  return () => editAgent(agent.id, { limits, soul, moved: { from: to, to: from } })
}

export async function moveProjectFolders(from: string, to: string, move: (prepared: string[]) => number) {
  const links = projectLinks()
  const projects = links.filter((p) => p.folder === from || p.folder.startsWith(from + '/'))
  if (!links.length || from === to) return move([])
  checkFolderMove(from, to)
  const { agents } = await listAgentInfo()
  const agentFor = (p: ProjectLink) => agents.find((a) => a.id === agentOfDm(p.channel))
  // Projects elsewhere whose agent was also given this folder, or one in it: that goes along too.
  const given = links.filter((p) => !projects.includes(p) && [...(agentFor(p)?.limits?.read ?? []), ...(agentFor(p)?.limits?.write ?? [])].some((place) => within(place, from)))
  const all = [...projects, ...given]
  if (!all.length) return move([])
  if (/[{}\r\n\0]/.test(to) || (projects.length && channelAround(to))) throw new Error('Choose a project folder outside a channel, without braces.')
  if (all.some((p) => changing.has(p.channel))) throw new Error('This project is already changing.')
  all.forEach((p) => changing.add(p.channel))
  const undo: (() => Promise<unknown>)[] = []
  try {
    for (const p of all) {
      if (p.agentGone) continue // no access to move
      const agent = agentFor(p)
      if (!agent) throw new Error('Check the agent for ' + p.folder + ' before moving it.')
      undo.push(await moveGrants(agent, from, to, p.folder))
    }
    return move(projects.map((p) => p.channel))
  } catch (error) {
    // Link rewriting can fail after the folder and project records moved. Keep their new grants then.
    const stayed = projects.length
      ? projectLinks().some((p) => projects.some((old) => old.channel === p.channel && old.folder === p.folder))
      : isFolder(from)
    if (stayed) await rollBack(undo, error)
    throw error
  } finally {
    all.forEach((p) => changing.delete(p.channel))
  }
}

const isFolder = (folder: string) => fs.statSync(path.join(NOTES_DIR, folder), { throwIfNoEntry: false })?.isDirectory() ?? false

/** What moved outside Nocha or was deleted, for the project page to offer a way back. moved: where its folder seems to be now. */
export function projectProblems(p: ProjectLink) {
  if (isFolder(p.folder)) return { folderGone: false, moved: '' }
  for (const note of [p.overview, p.memory]) {
    if (!note) continue
    const [now, rest] = [nameNow(note), note.slice(p.folder.length)]
    if (now !== note && now.endsWith(rest)) return { folderGone: true, moved: now.slice(0, -rest.length) }
  }
  return { folderGone: true, moved: '' }
}

async function whileChanging<T>(id: number, fn: (p: ProjectLink) => Promise<T>) {
  const p = projectLinks().find((item) => item.id === id)
  if (!p) throw new Error('This project is gone.')
  if (changing.has(p.channel)) throw new Error('This project is already changing.')
  changing.add(p.channel)
  try {
    return await fn(p)
  } finally {
    changing.delete(p.channel)
  }
}

/** The project's folder was moved outside Nocha: this is it now. Its agent's access goes there, so only I say so. */
export const relinkProjectFolder = (id: number, folder: string) => whileChanging(id, async (p) => {
  const to = checkFolder(folder)
  refresh({ force: true })
  if (isFolder(p.folder)) throw new Error('The project’s folder is still there. Use Rename or move… in its menu.')
  if (!to || /[{}\r\n\0]/.test(to) || !folders().includes(to) || !isFolder(to)) throw new Error('Choose an existing folder.')
  checkInVault(path.join(NOTES_DIR, to))
  if (channelAround(to)) throw new Error('Choose a notes folder outside a channel.')
  const free = () => {
    if (projectLinks().some((other) => other.id !== id && other.folder.toLowerCase() === to.toLowerCase())) throw new Error('That folder already has a project.')
  }
  free()
  let undo: (() => Promise<unknown>) | undefined
  if (!p.agentGone) {
    const agent = (await listAgentInfo()).agents.find((a) => a.id === agentOfDm(p.channel))
    if (!agent) throw new Error('Check this project’s agent on the Agents page first.')
    undo = await moveGrants(agent, p.folder, to)
  }
  try {
    const notes = refresh()
    const find = (note: string) => [to + note.slice(p.folder.length), nameNow(note)].find((n) => n.startsWith(to + '/') && notes.has(n))
    const overview = find(p.overview) ?? [...notes.keys()].find((n) => n.toLowerCase() === (to + '/readme').toLowerCase()) ?? to + p.overview.slice(p.folder.length)
    const memory = p.memory && (find(p.memory) ?? null)
    db.transaction(() => {
      free()
      const updated = stmt('UPDATE projects SET folder = ?, overview = ?, memory = ?, remember = CASE WHEN ? THEN remember ELSE 0 END WHERE id = ?')
        .run(to, overview, memory, Number(!!memory), id)
      if (!updated.changes) throw new Error('This project is gone.')
      renameFolderStars(p.folder, to)
      renameNoteStar(to + p.overview.slice(p.folder.length), overview)
    })()
  } catch (error) {
    if (undo) await rollBack([undo], error)
    throw error
  }
})

/** Another note of the project's folder as its overview. */
export const setProjectOverview = (id: number, note: string) => whileChanging(id, async (p) => {
  if (!note.startsWith(p.folder + '/') || !refresh().has(note)) throw new Error('Choose a note in the project folder.')
  if (note === p.memory) throw new Error('That note is the project’s memory. Choose another.')
  db.transaction(() => {
    stmt('UPDATE projects SET overview = ? WHERE id = ?').run(note, id)
    stmt("UPDATE OR REPLACE section_items SET ref = ? WHERE section_id = ? AND kind = 'note' AND ref = ?").run(note, p.section, p.overview)
  })()
})

/** A new agent in place of the deleted one, with its name and DM, so the conversations go on. What the old one
 *  could do went with it: this one reads the folder, edits it only if memory was on, and has no web. */
export const renewProjectAgent = (id: number) => whileChanging(id, async (p) => {
  if (!p.agentGone) throw new Error('This project has its agent.')
  const { icon } = stmt('SELECT icon FROM channels WHERE id = ?').get(p.channel) as { icon: string }
  const description = stmt('SELECT description FROM projects WHERE id = ?', true).get(id) as string
  const agent = agentOfDm(p.channel)!
  const place = 'notes:' + p.folder
  await newAgent({
    id: agent, label: agent, icon, dm: 'folders', about: 'Project assistant for ' + p.name,
    soul: projectSoul(p.name, p.folder, description, projectInstructions),
    limits: { web: false, agents: false, shell: false, commands: [], read: ['job', place], write: p.remember ? ['job', place] : ['job'] },
  })
})

/** Leave the section and its order intact, including any items the user added. */
export async function setProjectArchive(id: number, archived: boolean) {
  const project = projectLinks().find((p) => p.id === id)
  if (!project) throw new Error('This project is gone.')
  if (changing.has(project.channel)) throw new Error('This project is already changing.')
  if (!!project.archived === archived) return
  const agent = agentOfDm(project.channel)
  changing.add(project.channel)
  const changed: string[] = []
  try {
    clearJobsCache()
    const { jobs, errors } = await listJobs()
    const saved = stmt('SELECT archived_jobs FROM projects WHERE id = ?', true).get(id) as string | null
    const paused = new Set(saved ? archivedJobs(saved).paused : [])
    // One moved to another agent meanwhile resumes too, unless that one's project is archived.
    const resting = new Set(projectLinks().filter((p) => p.archived && p.id !== id).map((p) => agentOfDm(p.channel)))
    if (!archived && Object.keys(errors).some((j) => paused.has(j))) throw new Error('Check the paused jobs on the Agents page before restoring.')
    for (const job of jobs) {
      if (job.paused === archived || (archived ? job.agent !== agent : !paused.has(job.name) || resting.has(job.agent))) continue
      await pauseJob(job.name, archived)
      changed.push(job.name)
    }
    const known = jobs.filter((j) => j.agent === agent).map((j) => j.name)
    const result = stmt('UPDATE projects SET archived_jobs = ? WHERE id = ?').run(archived ? JSON.stringify({ paused: changed, known }) : null, id)
    if (!result.changes) throw new Error('This project is gone.')
  } catch (error) {
    await rollBack(changed.map((job) => () => pauseJob(job, !archived)), error)
    throw error
  } finally {
    changing.delete(project.channel)
  }
}

/** Forgets the project and its section. Its notes, conversations, agent and jobs stay. */
export async function deleteProject(id: number) {
  const project = projectLinks().find((p) => p.id === id)
  if (!project) throw new Error('This project is gone.')
  if (changing.has(project.channel)) throw new Error('This project is already changing.')
  db.transaction(() => {
    store(GONE_REFS, JSON.stringify({ ...goneRefs(db), [project.ref]: project.folder }))
    stmt('DELETE FROM projects WHERE id = ?').run(id)
    if (project.section) stmt('DELETE FROM sections WHERE id = ?').run(project.section)
  })()
  // The empty DM of an agent deleted before goes now too. The project is gone either way.
  await syncAgentAuthors().catch((e) => console.error('sync agents:', e))
}

/** The sidebar is a shortcut. Keep custom items and order even while the section is hidden. */
export const setProjectSidebar = db.transaction((id: number, visible: boolean) => {
  const p = projectLinks().find((item) => item.id === id)
  if (!p || p.archived) throw new Error('Choose an active project.')
  let section = p.section
  if (visible && !section) {
    section = createSection(p.name, { kind: 'channel', ref: p.channel })
    setInSection(section, { kind: 'note', ref: p.overview }, true)
    setInSection(section, { kind: 'folder', ref: p.folder }, true)
    if (p.memory) setInSection(section, { kind: 'note', ref: p.memory }, true)
  }
  stmt('UPDATE projects SET section_id = ?, in_sidebar = ? WHERE id = ?').run(section, Number(visible), id)
})

function projectSoul(name: string, folder: string, description: string, instructions: string) {
  return ['You work with me on ' + name + '. The project folder is ' + folder + '.', description, instructions].filter(Boolean).join('\n')
}

export async function projectAgent(p: ProjectLink) {
  const agent = (await listAgentInfo()).agents.find((a) => dmChannelOf(a.id) === p.channel)
  if (!agent || agent.default) throw new Error('This project’s agent could not be found.')
  const description = stmt('SELECT description FROM projects WHERE id = ?', true).get(p.id) as string
  const prefix = projectSoul(p.name, p.folder, description, '')
  // Agent instructions can also be edited outside the project page.
  const custom = agent.soul !== prefix && !agent.soul.startsWith(prefix + '\n')
  const instructions = custom ? agent.soul : agent.soul.slice(prefix.length).trim()
  const place = 'notes:' + p.folder
  const version = hashOf(JSON.stringify([p.name, p.folder, description, agent.label, agent.icon, agent.soul, agent.limits]))
  const settings: ProjectSettings = {
    id: p.id, name: p.name, agentName: agent.id, icon: agent.icon, description, instructions, version, custom,
    write: agent.limits?.write.includes(place) ?? false, web: !!agent.limits?.web,
  }
  return { agent, settings }
}

export async function updateProject(input: ProjectSettings) {
  const p = projectLinks().find((item) => item.id === input.id)
  if (!p || p.archived) throw new Error('Choose an active project.')
  if (changing.has(p.channel)) throw new Error('This project is already changing.')
  const name = checkTitle(input.name)
  const icon = lastEmoji(input.icon) || '📁'
  const description = input.description.trim()
  if (name.length > 40 || /[\r\n\0]/.test(name) || description.length > 2000)
    throw new Error('Check the name and shorten the description.')
  changing.add(p.channel)
  try {
    const { agent, settings } = await projectAgent(p)
    if (settings.version !== input.version) throw new Error('Project settings changed. Reload before saving.')
    if (!agent.limits) throw new Error('Check this agent’s limits on the Agents page.')
    const instructions = input.instructions.trim()
    // Opening lines I wrote myself are kept as they are, not put under the standard ones.
    const soul = settings.custom && instructions ? instructions : projectSoul(name, p.folder, description, instructions)
    if (soul.length > 6000) throw new Error('Shorten the description or instructions.')
    const place = 'notes:' + p.folder
    const write = agent.limits.write.filter((item) => item !== place)
    if (input.write) write.push(place)
    const limits = { ...agent.limits, write, web: input.web }
    if (input.web && !settings.web && [...limits.read, ...limits.write].includes('notes'))
      throw new Error('Choose how to combine web and full vault access on the Agents page.')
    const edited = await editAgent(agent.id, { label: input.agentName, icon, soul, about: agent.about === 'Project assistant for ' + p.name ? 'Project assistant for ' + name : agent.about, limits })
    try {
      db.transaction(() => {
        const updated = stmt('UPDATE projects SET name = ?, description = ?, remember = CASE WHEN ? THEN remember ELSE 0 END WHERE id = ?')
          .run(name, description, Number(input.write || !settings.write), p.id)
        if (!updated.changes) throw new Error('The project is gone.')
        if (p.section && (name !== p.name || icon !== agent.icon)) renameSection(p.section, icon + ' ' + name)
      })()
    } catch (error) {
      await editAgent(edited.id, { label: agent.label, icon: agent.icon, soul: agent.soul, about: agent.about, limits: agent.limits })
      throw error
    }
  } finally {
    changing.delete(p.channel)
  }
}

export async function acceptProject(plan: ReturnType<typeof projectProposal>) {
  const { makeCustomJob } = await import('./new-job.server')
  const { input, folder, overview, notes, jobs } = plan
  const made = await createProject(input, overview)
  const agent = agentOfDm(made.channel)!
  const result = ['[Open project](/projects/' + made.id + ') · @' + agent]
  for (const note of notes) {
    try {
      createNote(folder + '/' + note.title, '# ' + note.title + '\n\n' + note.body + '\n')
      result.push('Created note · ' + note.title)
    } catch (e) {
      result.push('Skipped note ' + note.title + ' · ' + errorText(e))
    }
  }
  for (const job of jobs) {
    try {
      await makeCustomJob({
        ...job, agent, instructions: '',
        rules: { read: ['job', 'notes:' + folder], write: ['job:data'], web: false, agents: false, shell: false, commands: [] },
      })
      result.push('Scheduled ' + job.label + ' · ' + job.schedule.join(', '))
    } catch (e) {
      result.push('Couldn’t schedule ' + job.label + ' · ' + errorText(e))
    }
  }
  notify('sidebar')
  return result.join('\n\n')
}
