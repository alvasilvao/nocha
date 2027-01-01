import { createServerFn } from '@tanstack/react-start'
import type { ProjectInput, ProjectSettings } from '#/lib/projects'
import { notify } from '#/server/bus.server'
import { projectHome } from '#/server/project-home.server'
import { createProject, deleteProject, relinkProjectFolder, renewProjectAgent, setProjectOverview, updateProject, setProjectArchive, setProjectMemory, setProjectSidebar } from '#/server/projects.server'

export const newProject = createServerFn({ method: 'POST' })
  .validator((input: ProjectInput) => {
    for (const key of ['name', 'icon', 'description', 'existing', 'instructions'] as const)
      if (typeof input?.[key] !== 'string') throw new Error('Missing project details')
    if (input.agentName !== undefined && typeof input.agentName !== 'string') throw new Error('Choose an agent name')
    return input
  })
  .handler(async ({ data }) => {
    const made = await createProject(data)
    notify('sidebar')
    return made
  })

export const archiveProject = createServerFn({ method: 'POST' })
  .validator((data: { id: number; archived: boolean }) => {
    if (!Number.isSafeInteger(data?.id) || typeof data.archived !== 'boolean') throw new Error('Choose a project')
    return data
  })
  .handler(async ({ data }) => {
    await setProjectArchive(data.id, data.archived)
    notify('sidebar')
  })

export const removeProject = createServerFn({ method: 'POST' })
  .validator((id: number) => {
    if (!Number.isSafeInteger(id)) throw new Error('Choose a project')
    return id
  })
  .handler(async ({ data }) => {
    await deleteProject(data)
    notify('sidebar')
  })

export const changeProjectMemory = createServerFn({ method: 'POST' })
  .validator((data: { id: number; enabled: boolean }) => {
    if (!Number.isSafeInteger(data?.id) || typeof data.enabled !== 'boolean') throw new Error('Choose a project')
    return data
  })
  .handler(async ({ data }) => {
    await setProjectMemory(data.id, data.enabled)
    notify('sidebar')
  })

export const showProjectSection = createServerFn({ method: 'POST' })
  .validator((data: { id: number; visible: boolean }) => {
    if (!Number.isSafeInteger(data?.id) || typeof data.visible !== 'boolean') throw new Error('Choose a project')
    return data
  })
  .handler(({ data }) => {
    setProjectSidebar(data.id, data.visible)
    notify('sidebar')
  })

export const getProjectHome = createServerFn({ method: 'GET' })
  .validator((data: { id: number; query?: string; limit?: number }) => {
    if (!Number.isSafeInteger(data?.id)) throw new Error('Choose a project')
    return { id: data.id, query: String(data.query ?? '').trim().slice(0, 200), limit: Math.min(100000, Math.max(1, Math.floor(data.limit || 50))) }
  })
  .handler(({ data }) => projectHome(data.id, data.query, data.limit))

export const saveProjectSettings = createServerFn({ method: 'POST' })
  .validator((data: ProjectSettings) => {
    if (!Number.isSafeInteger(data?.id) || typeof data.web !== 'boolean' || typeof data.write !== 'boolean') throw new Error('Invalid project settings')
    for (const key of ['name', 'agentName', 'description', 'instructions', 'icon', 'version'] as const)
      if (typeof data[key] !== 'string') throw new Error('Missing project settings')
    return data
  })
  .handler(async ({ data }) => {
    await updateProject(data)
    notify('sidebar')
  })

/** Puts right what changed outside the project's page: its folder moved, its overview renamed or its agent deleted. */
export const repairProject = createServerFn({ method: 'POST' })
  .validator((data: { id: number; folder: string } | { id: number; overview: string } | { id: number; agent: true }) => {
    if (!Number.isSafeInteger(data?.id)) throw new Error('Choose a project')
    if ('folder' in data ? typeof data.folder !== 'string' : 'overview' in data ? typeof data.overview !== 'string' : data.agent !== true)
      throw new Error('Choose what to repair')
    return data
  })
  .handler(async ({ data }) => {
    if ('folder' in data) await relinkProjectFolder(data.id, data.folder)
    else if ('overview' in data) await setProjectOverview(data.id, data.overview)
    else await renewProjectAgent(data.id)
    notify('sidebar')
  })
