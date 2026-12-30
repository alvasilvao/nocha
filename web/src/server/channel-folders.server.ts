// The folder of a channel (feeds.server.ts): giving a job's channel its own, renaming it with the job, and
// tagging any other folder as a channel or taking the tag away. Server only.
import fs from 'node:fs'
import path from 'node:path'
import { stmt } from './db.server'
import { freeChannelId, syncFeeds } from './feeds.server'
import {
  NOTES_DIR,
  channelAround,
  channelMarks,
  isChannelFolder,
  refresh,
  removeChannelMark,
  renameFolder,
  renameNote,
  writeChannelMark,
} from './notes.server'
import { folders } from './paths.server'
import { safeName } from '#/lib/names'

/** Where a job's channel gets its folder: Jobs/<its label> (nocha.toml's [folders]). */
const JOBS = folders().jobs

/** The channel a folder's tag names, or ''. */
function markOf(folder: string) {
  try {
    return /^\s*channel\s*:\s*(\S+)\s*$/m.exec(fs.readFileSync(path.join(NOTES_DIR, ...folder.split('/'), '.channel'), 'utf8'))?.[1] ?? ''
  } catch {
    return ''
  }
}

/**
 * The channel's folder, given to it on its first note: Jobs/ and its label ('Jobs/Football'), or
 * the label with a number if another channel has that folder. The folder is tagged with the channel.
 */
export function channelFolder(channelId: string) {
  const ch = stmt('SELECT folder, label FROM channels WHERE id = ?').get(channelId) as
    | { folder: string | null; label: string }
    | undefined
  if (!ch) throw new Error(`No channel ${channelId}`)
  if (ch.folder !== null) return ch.folder // '': the Journal, at the vault's top
  const base = `${JOBS}/${safeName(ch.label) || safeName(channelId) || 'Channel'}`
  const taken = stmt('SELECT 1 FROM channels WHERE folder = ? COLLATE NOCASE')
  let folder = base
  // A folder a run already tagged as this channel, for its notes (lib/permissions.py), is this channel's.
  const others = (f: string) => fs.existsSync(path.join(NOTES_DIR, ...f.split('/'))) && markOf(f) !== channelId
  for (let n = 2; taken.get(folder) || others(folder); n++) folder = `${base} ${n}`
  stmt('UPDATE channels SET folder = ? WHERE id = ?').run(folder, channelId)
  fs.mkdirSync(path.join(NOTES_DIR, ...folder.split('/')), { recursive: true })
  writeChannelMark(folder, channelId)
  return folder
}

/**
 * A renamed job's folder follows its name (Jobs/Berlin → Jobs/Munich), with links written with its path. Only
 * while it has the name Nocha gave it: one I renamed or moved stays. Call before the channel shows the new label.
 * `root`: the folder it was given its own in (a study topic's is Study/).
 */
export function renameJobFolder(channelId: string, label: string, root = JOBS) {
  // A folder a run has just tagged may not have its channel yet.
  syncFeeds()
  const ch = stmt('SELECT folder, label FROM channels WHERE id = ?').get(channelId) as
    | { folder: string | null; label: string }
    | undefined
  if (!ch?.folder) return
  const given = `${root}/${safeName(ch.label)}`
  if (ch.folder !== given && !(ch.folder.startsWith(given + ' ') && /^\d+$/.test(ch.folder.slice(given.length + 1)))) return
  const name = safeName(label)
  if (!name || name === safeName(ch.label)) return
  const base = `${root}/${name}`
  const taken = stmt('SELECT 1 FROM channels WHERE folder = ? COLLATE NOCASE AND id != ?')
  // Whatever the case: `lower` and `Lower` are one folder on a Mac, where these notes may be synced.
  const beside = path.join(NOTES_DIR, ...root.split('/'))
  const names = new Set(
    (fs.existsSync(beside) ? fs.readdirSync(beside) : []).filter((n) => `${root}/${n}` !== ch.folder).map((n) => n.toLowerCase()),
  )
  const others = (f: string) => names.has(f.slice(root.length + 1).toLowerCase())
  let folder = base
  for (let n = 2; taken.get(folder, channelId) || others(folder); n++) folder = `${base} ${n}`
  let from = ch.folder
  // Only the case changes: syncFeeds takes the two for one folder, so it goes by way of another name.
  if (from.toLowerCase() === folder.toLowerCase()) {
    from = `${folder} (renaming)`
    renameFolder(ch.folder, from)
    syncFeeds()
  }
  renameFolder(from, folder)
  syncFeeds()
}

/**
 * A renamed study topic's notes follow its name: the topic note (Study/Rust.md) and the lessons folder
 * (Study/Rust/), with links to them. A lessons folder I renamed or moved stays. All or nothing.
 */
export function renameTopicNotes(channelId: string, from: string, to: string) {
  const note = (name: string) => `Study/${name}`
  const hasNote = fs.existsSync(path.join(NOTES_DIR, 'Study', `${from}.md`))
  if (hasNote) renameNote(note(from), note(to))
  try {
    renameJobFolder(channelId, to, 'Study')
  } catch (e) {
    if (hasNote) renameNote(note(to), note(from))
    throw e
  }
}

/** Whether a channel's folder can stop being one: not a job's (it writes there) nor the Journal. */
export const canUntag = (channelId: string) => channelId.startsWith('folder:')

/**
 * Tags a folder as a channel (on) or takes the tag away (off), and brings the channels in line.
 * Returns the channel's name (on). Off, the folder's notes stay; its channel goes.
 */
export function setChannel(folder: string, on: boolean) {
  refresh({ force: true })
  if (on) {
    if (!fs.existsSync(path.join(NOTES_DIR, ...folder.split('/')))) throw new Error('This folder was moved or deleted elsewhere')
    const around = channelAround(folder)
    if (around === folder) return channelNameOf(folder)
    if (around) throw new Error(`It’s inside ${around}, which is a channel already`)
    const inside = [...channelMarks().keys()].find((f) => f.startsWith(folder + '/'))
    if (inside) throw new Error(`${inside}, inside it, is a channel: a channel can’t hold another`)
    writeChannelMark(folder, freeChannelId(folder))
  } else {
    if (!isChannelFolder(folder)) return null
    const id = channelMarks().get(folder) || (stmt('SELECT id FROM channels WHERE folder = ?', true).get(folder) as string | undefined)
    if (id && !canUntag(id)) throw new Error('This is a job’s channel (or the Journal): it stays one')
    removeChannelMark(folder)
    syncFeeds({ force: true, untagged: id })
    return null
  }
  syncFeeds()
  return on ? channelNameOf(folder) : null
}

const channelNameOf = (folder: string) =>
  (stmt('SELECT name FROM channels WHERE folder = ? COLLATE NOCASE', true).get(folder) as string | undefined) ?? null
