// Where a project may go, and a proposed one made ready to show: checked before I see the plan, and again when it's made.
import fs from 'node:fs'
import path from 'node:path'
import { DM_PREFIX, availableAgentName } from '#/lib/dm'
import { ROOT, stmt } from './db.server'
import { NOTES_DIR, channelAround, checkInVault, fileOf, folders, refresh } from './notes.server'
import { projectProposal } from './project-proposal.server'

/** Throws if a project can't go in `folder` (`existing`: one I have). Returns its README's file name, if it has one, and its overview. */
export function checkProjectPlace(folder: string, existing: boolean) {
  const key = folder.toLowerCase()
  const dir = path.join(NOTES_DIR, folder)
  if ((stmt('SELECT folder FROM projects', true).all() as string[]).some((f) => f.toLowerCase() === key))
    throw new Error('That folder already has a project. Open or delete it under Projects.')
  refresh({ force: true })
  checkInVault(dir)
  if (!existing) checkInVault(path.dirname(dir))
  if (channelAround(folder)) throw new Error('Choose a notes folder outside a channel.')
  if (existing) {
    if (!folders().includes(folder) || !fs.statSync(dir).isDirectory()) throw new Error('Choose an existing folder.')
  } else if (fs.existsSync(dir) || folders().some((f) => f.toLowerCase() === key)) {
    throw new Error('This folder exists. Choose it under Existing folder to keep its notes.')
  }
  const old = existing ? fs.readdirSync(dir).find((f) => f.toLowerCase() === 'readme.md') : undefined
  if (old && (!fs.lstatSync(path.join(dir, old)).isFile() || !old.endsWith('.md')))
    throw new Error('The existing README must be a regular Markdown file ending in .md.')
  const overview = folder + '/' + (old ? old.slice(0, -3) : 'README')
  checkInVault(fileOf(overview))
  return { old, overview }
}

/** The names bin/agent won't give a new agent (lib/agent_names.py taken): an agent's, or one a deleted agent's DM still has. */
function takenAgentNames() {
  const inside = (...dir: string[]) => {
    try {
      return fs.readdirSync(path.join(ROOT, ...dir))
    } catch {
      return []
    }
  }
  const dms = (stmt('SELECT id FROM channels', true).all() as string[]).filter((id) => id.startsWith(DM_PREFIX)).map((id) => id.slice(DM_PREFIX.length))
  return [...inside('agents'), ...inside('state', 'dm'), ...dms]
}

/** A proposal as it's kept and shown: its folder is free to use, and its agent has the name it will get. */
export function prepareProposal(raw: unknown) {
  const { input, folder } = projectProposal(raw)
  checkProjectPlace(folder, !!input.existing)
  const proposal = { ...(raw as Record<string, unknown>), agentName: availableAgentName(input.agentName, takenAgentNames()) }
  return { proposal, review: projectProposal(proposal).review }
}
