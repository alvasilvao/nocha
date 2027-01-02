import { lastEmoji } from '#/lib/section-icon'
import { MAX_TIMES, parseEntry } from '#/lib/schedule-words'
import { isZone } from '#/lib/time-zones'
import { projectsFolder } from '#/lib/projects'
import { checkFolder, checkTitle, folders } from './notes-index.server'

function fields(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected project details')
  return value as Record<string, unknown>
}

function text(value: unknown, max: number) {
  if (typeof value !== 'string' || !value.trim() || value.length > max || value.trim().startsWith('--') || value.includes('\0'))
    throw new Error('Check the text and length of the project details')
  return value.trim()
}

function list(value: unknown, max: number) {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > max) throw new Error('Check the number of starter notes, jobs and times')
  return value as unknown[]
}

// Rebuild the plan from untrusted message metadata. Never pass through model-supplied permissions.
export function projectProposal(raw: unknown) {
  const p = fields(raw)
  if (p.do !== 'propose-project' || typeof p.write !== 'boolean' || typeof p.remember !== 'boolean' || (p.remember && !p.write))
    throw new Error('Specify editing and memory. Memory requires editing.')
  if (p.web !== undefined && typeof p.web !== 'boolean') throw new Error('Specify whether the agent can use the web.')
  const name = checkTitle(text(p.name, 40))
  const existing = p.existing === '' || p.existing === undefined ? '' : checkFolder(text(p.existing, 500))
  if (p.existing && !existing) throw new Error('Choose a folder inside the notes vault')
  const agentName = text(p.agentName, 40)
  if (!/^[a-z0-9][a-z0-9-]*$/.test(agentName) || /[{}\r\n]/.test(name + existing)) throw new Error('Check the project, folder and agent names')
  const input = {
    name, agentName, existing, icon: lastEmoji(text(p.icon, 32)) || '📁',
    description: text(p.description, 2000), instructions: text(p.instructions, 3000),
    web: p.web ?? true, write: p.write, remember: p.remember,
  }
  const overview = text(p.overview, 8000)
  const titles = new Set(['readme', 'memory'])
  const notes = list(p.notes, 12).map((item) => {
    const n = fields(item)
    const title = checkTitle(text(n.title, 80))
    if (titles.has(title.toLowerCase()) || /\.md$|[\r\n]/i.test(title)) throw new Error('Use distinct note titles without extensions, excluding README and Memory')
    titles.add(title.toLowerCase())
    return { title, body: text(n.body, 4000) }
  })
  const jobs = list(p.jobs, 5).map((item) => {
    const j = fields(item)
    const schedule = list(j.schedule, MAX_TIMES).map((s) => text(s, 100))
    if (!schedule.length || schedule.some((s) => !parseEntry(s))) throw new Error('Check each job’s schedule')
    const timezone = j.timezone === undefined || j.timezone === '' ? '' : text(j.timezone, 100)
    if (timezone && !isZone(timezone)) throw new Error('Check each job’s time zone: a name like Europe/Rome')
    return { label: text(j.label, 60), icon: lastEmoji(text(j.icon ?? '📆', 32)), prompt: text(j.prompt, 8000), schedule, timezone }
  })
  const folder = existing || projectsFolder(folders()) + '/' + name
  // Quote Markdown punctuation so note content can't hide the plan behind a link or embed.
  const plain = (s: string) => s.replace(/[\\`*_{}[\]()<>!#~|]/g, '\\$&').replace(/\n/g, '  \n')
  const lines = [
    '**' + input.icon + ' ' + plain(name) + '**', plain(input.description),
    (existing ? '**Use folder** · ' : '**New folder** · ') + plain(folder),
    '**Agent** · `@' + agentName + '` · ' + (input.write ? 'can edit' : 'read only') + ' · project folder only · web ' + (input.web ? 'on' : 'off') + ' · memory ' + (input.remember ? 'on' : 'off'),
    plain(input.instructions),
    existing ? '**README** · only if missing' : '**README**', plain(overview),
    ...notes.map((n) => '**Note · ' + plain(n.title) + '**\n\n' + plain(n.body)),
    ...jobs.map((j) => '**Job · ' + j.icon + ' ' + plain(j.label) + '** · ' + j.schedule.join(', ') + (j.timezone ? ' (always ' + plain(j.timezone) + ' time)' : '') + '\n\n' + plain(j.prompt)),
  ]
  if (jobs.length) lines.push('Scheduled jobs can read the project folder and post results. Their web access is off.')
  const review = '\n\n---\n\n' + lines.join('\n\n') + '\n\nReply **Create project** to confirm, or tell me what to change.'
  return { input, folder, overview, notes, jobs, review }
}
