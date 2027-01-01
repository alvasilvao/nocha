export type ProjectInput = {
  name: string
  icon: string
  description: string
  agentName?: string
  existing: string
  instructions: string
  web?: boolean
  write: boolean
  remember: boolean
  sidebar?: boolean
}

export const projectInstructions = 'Start each conversation by reading the project README. Use the project notes to answer questions. Ask before changing the overview.'

export type ProjectLink = { id: number; ref: string; name: string; folder: string; channel: string; overview: string; sidebar: number; section: number | null; archived: number; remember: number; memory: string | null; /** Its agent was deleted. */ agentGone?: boolean }

export function projectChannel(projects: ProjectLink[], note: string) {
  return projects.find((p) => !p.archived && !p.agentGone && note.startsWith(p.folder + '/'))?.channel
}

export type ProjectSettings = Pick<ProjectInput, 'name' | 'icon' | 'description' | 'instructions' | 'write'> & {
  id: number
  agentName: string
  web: boolean
  /** The agent's opening lines were changed elsewhere: `instructions` is all it's told, name and description included. */
  custom?: boolean
  version: string
}

export const projectTabs = ['overview', 'conversations', 'jobs', 'notes', 'todos', 'settings'] as const
export type ProjectTab = typeof projectTabs[number]
export const projectLink = (id: number, tab: ProjectTab = 'overview') => ({
  to: '/projects/$id' as const, params: { id: String(id) }, search: tab === 'overview' ? {} : { tab },
})

/** The folder new projects go in: Projects, or the one there already in other letters (two on Linux would be one on a Mac). */
export const projectsFolder = (folders: string[]) =>
  folders.includes('Projects') ? 'Projects' : (folders.find((f) => f.toLowerCase() === 'projects') ?? 'Projects')
