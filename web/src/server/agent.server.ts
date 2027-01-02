// Direct messages with agents (lib/dm.ts). Server only.
//
// A question I ask is a post of mine in a DM, kept as a note in DMs/<Agent>/ (DMs/Nocha/ for the
// default agent), a folder tagged as the channel, not under Jobs/: these aren't job results. The agent answers in its thread:
// the question is its own "reply" for bin/bot-reply (answers.server.ts startReply), which runs in
// the notes vault with its rules (nocha.toml's [conversations]). Follow-ups are replies, as in any bot thread.
import fs from 'node:fs'
import path from 'node:path'
import { stmt } from './db.server'
import { syncFeeds } from './feeds.server'
import { safeName } from '#/lib/names'
import { postMessage } from './messages.server'
import { CHANNEL_MARK, NOTES_DIR, refresh, renameFolder, writeChannelMark } from './notes.server'
import { startReply } from './answers.server'
import { hm, ymd } from '#/lib/dates'
import { errorText } from '#/lib/errors'
import { folders, replyCommand } from './paths.server'
import { anyUnread } from './unread.server'
import { aboutNote } from '#/lib/ask-note'
import { DEFAULT_AGENT, DM_CHANNEL, agentOfDm } from '#/lib/dm'

/** What marks a question of mine as one for an agent (its post's meta.agent, its spec's agent and job;
 *  bin/bot-reply's AGENT): answered by Claude in the notes vault. Not a channel. */
export const AGENT = 'claude'

/** Where DMs are kept, a folder each (DMs/Nocha, DMs/Tutor; nocha.toml's [folders] dms). Not itself a channel. */
const DMS_FOLDER = folders().dms

/** Where a DM's questions are kept: DMs/<its agent's name> (a number after it if that folder is taken). */
function folderOf(agent: string, label: string) {
  const base = `${DMS_FOLDER}/${agent === DEFAULT_AGENT.id ? 'Nocha' : safeName(label) || agent}`
  const taken = stmt('SELECT 1 FROM channels WHERE folder = ? COLLATE NOCASE')
  let folder = base
  for (let n = 2; taken.get(folder) || fs.existsSync(path.join(NOTES_DIR, ...folder.split('/'))); n++) folder = `${base} ${n}`
  return folder
}
export const MAX_QUESTION = 20_000

/** The default agent's DM, and with `folder` its folder (DMs/Nocha/,
 *  tagged): the folder is made with the first question, not before, so a new install writes nothing
 *  in the vault until it's asked to. Returns the folder, or null while there's none. Another agent's
 *  DM channel is made by agents.server.ts syncAgentAuthors; its folder, here, with its first question. */
export function ensureAgentChannel(opts: { folder: false }): string | null
export function ensureAgentChannel(opts?: { folder?: true }): string
export function ensureAgentChannel({ folder: make = true }: { folder?: boolean } = {}) {
  stmt(
    `INSERT INTO channels (id, name, icon, label, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`,
  ).run(DM_CHANNEL, DM_CHANNEL, DEFAULT_AGENT.icon, DEFAULT_AGENT.label, Date.now())
  return make ? dmFolder(DM_CHANNEL) : (stmt('SELECT folder FROM channels WHERE id = ?', true).get(DM_CHANNEL) as string | null)
}

/** What the default agent was called before it was Nocha. */
const OLD_LABEL = 'Assistant'
/** The folders the default agent's DM had when it was #claude, and when the agent was Assistant. */
const OLD_FOLDERS = ['Claude', `${DMS_FOLDER}/${OLD_LABEL}`]

/**
 * Once, on start: the default agent's DM from Claude/ or DMs/Assistant/ to DMs/Nocha/, with its posts, threads and
 * the links to them (the channel itself was renamed in db.server.ts). Left where it is if it can't
 * be moved: it works there too (notes-index.server.ts reads its old tag as this DM's).
 */
export function moveOldDmFolder() {
  const row = stmt('SELECT folder, COALESCE(bot_label, label) AS label FROM channels WHERE id = ?').get(DM_CHANNEL) as
    | { folder: string | null; label: string }
    | undefined
  const old = row?.folder
  if (!old || !OLD_FOLDERS.includes(old) || !fs.existsSync(path.join(NOTES_DIR, ...old.split('/'), CHANNEL_MARK))) return
  if (old !== 'Claude' && row.label === OLD_LABEL) return // I call it Assistant: that's its folder
  const folder = folderOf(DEFAULT_AGENT.id, row.label)
  renameFolder(old, folder)
  writeChannelMark(folder, DM_CHANNEL)
  refresh({ force: true })
  syncFeeds({ force: true })
}

/** Whether an agent's DM is there: the default agent's always is, another's goes with its agent. */
export const hasDm = (channel: string) => channel === DM_CHANNEL || !!stmt('SELECT 1 FROM channels WHERE id = ?').get(channel)

/** The DM's folder in the vault, made (and tagged as the channel) if it has none yet. */
function dmFolder(channel: string): string {
  const agent = agentOfDm(channel)
  if (!agent) throw new Error('Not a direct message')
  const row = stmt('SELECT folder, COALESCE(bot_label, label) AS label FROM channels WHERE id = ?').get(channel) as
    | { folder: string | null; label: string }
    | undefined
  if (!row) throw new Error('No such direct message')
  const folder = row.folder ?? folderOf(agent, row.label)
  // Made, or made again: a folder deleted or untagged since (in Obsidian, say) would take the
  // question's note out of the channel at the next sync.
  const mark = path.join(NOTES_DIR, ...folder.split('/'), CHANNEL_MARK)
  if (!row.folder || !fs.existsSync(mark)) {
    fs.mkdirSync(path.dirname(mark), { recursive: true })
    writeChannelMark(folder, channel)
  }
  if (!row.folder) stmt('UPDATE channels SET folder = ? WHERE id = ?').run(folder, channel)
  return folder
}

/** The question's note name: when, then its first words ('2026-12-15 1532 Sourdough starter from when'). */
export function questionNoteName(text: string, at = new Date()) {
  const when = `${ymd(at)} ${hm(at, '')}`
  const first = text.split('\n').find((l) => l.trim()) ?? ''
  const words = safeName(first.replace(/[*_`>~]/g, ' '))
    .split(' ')
    .slice(0, 6)
    .join(' ')
    .slice(0, 60)
    .trim()
  return words ? `${when} ${words}` : when
}

/** A free note name in the DM's folder (a number after it if two questions share a minute and words). */
function freeNoteName(base: string, folder: string) {
  let name = base
  for (let n = 2; fs.existsSync(path.join(NOTES_DIR, ...folder.split('/'), `${name}.md`)); n++) name = `${base} ${n}`
  return name
}

/**
 * Asks an agent: posts my question in our DM (the default agent's unless `channel` names another's)
 * and starts its answer. Returns the question's id (the thread) and, if the answer couldn't start,
 * why (the thread shows "Not answered · Try again"). `about`: the note I ask about (lib/ask-note.ts).
 */
export async function askClaude(text: string, channel: string = DM_CHANNEL, about?: string, pasted = 0): Promise<{ id: number; error: string | null }> {
  const t = text.trim()
  if (!t) throw new Error('Nothing to ask')
  if (t.length > MAX_QUESTION) throw new Error('Too long')
  if (!replyCommand()) throw new Error('Nothing answers questions here (nocha.toml’s reply)')
  if (channel === DM_CHANNEL) ensureAgentChannel({ folder: false })
  const folder = dmFolder(channel)
  const news = anyUnread(channel)
  const id = postMessage({
    channel,
    author: 'me',
    body: about ? aboutNote(about, t) : t,
    note: freeNoteName(questionNoteName(t), folder),
    meta: { agent: AGENT, ...(pasted ? { pasted } : {}) },
  })
  // My own question isn't news: a DM that was all read stays so (asked from Agents or a note, it isn't on screen).
  if (!news)
    stmt(
      `INSERT INTO reads (channel_id, last_read_id) VALUES (?, ?)
       ON CONFLICT(channel_id) DO UPDATE SET last_read_id = excluded.last_read_id`,
    ).run(channel, id)
  try {
    await startReply(id)
    return { id, error: null }
  } catch (e) {
    return { id, error: errorText(e) }
  }
}
