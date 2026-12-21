// Direct messages with agents (lib/dm.ts). Server only.
//
// A question I ask is a post of mine in a DM, kept as a note in Claude/ (the default agent's; another
// agent's in DMs/<Agent>/: not inside Claude/, as a channel's folder can't hold another's), a folder
// tagged as the channel, not under Jobs/: these aren't job results. The agent answers in its thread:
// the question is its own "reply" for bin/bot-reply (threads.server.ts startReply), which runs in
// the notes vault with its rules (~/notes/.claude/). Follow-ups are replies, as in any bot thread.
import fs from 'node:fs'
import path from 'node:path'
import { stmt } from './db.server'
import { safeName } from './feeds.server'
import { postMessage } from './messages.server'
import { CHANNEL_MARK, NOTES_DIR, writeChannelMark } from './notes.server'
import { startReply } from './threads.server'
import { hm, ymd } from '#/lib/dates'
import { errorText } from '#/lib/errors'
import { folders, replyCommand } from './paths.server'
import { DM_CHANNEL, agentOfDm } from '#/lib/dm'

export const AGENT = DM_CHANNEL
const AGENT_FOLDER = folders().claude // nocha.toml's [folders]
const INFO = { name: DM_CHANNEL, icon: '🤖', label: 'Assistant' }

/** Where other agents' DMs are kept, a folder each (DMs/Tutor; nocha.toml's [folders] dms). Not itself a channel. */
export const DMS_FOLDER = folders().dms

/** Where a DM's questions are kept: Claude/ for the default agent's, DMs/<its name> for another's
 *  (a number after it if that folder is taken). */
function folderOf(channel: string, agent: string, label: string) {
  if (channel === DM_CHANNEL) return AGENT_FOLDER
  const base = `${DMS_FOLDER}/${safeName(label) || agent}`
  const taken = stmt('SELECT 1 FROM channels WHERE folder = ? COLLATE NOCASE')
  let folder = base
  for (let n = 2; taken.get(folder) || fs.existsSync(path.join(NOTES_DIR, ...folder.split('/'))); n++) folder = `${base} ${n}`
  return folder
}
export const MAX_QUESTION = 20_000

/** The default agent's DM (the channel that was #claude), and with `folder` its folder (Claude/,
 *  tagged): the folder is made with the first question, not before, so a new install writes nothing
 *  in the vault until it's asked to. Returns the folder, or null while there's none. Another agent's
 *  DM channel is made by agents.server.ts syncAgentAuthors; its folder, here, with its first question. */
export function ensureAgentChannel(opts: { folder: false }): string | null
export function ensureAgentChannel(opts?: { folder?: true }): string
export function ensureAgentChannel({ folder: make = true }: { folder?: boolean } = {}) {
  stmt(
    `INSERT INTO channels (id, name, icon, label, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`,
  ).run(AGENT, INFO.name, INFO.icon, INFO.label, Date.now())
  return make ? dmFolder(AGENT) : (stmt('SELECT folder FROM channels WHERE id = ?', true).get(AGENT) as string | null)
}

/** The DM's folder in the vault, made (and tagged as the channel) if it has none yet. */
function dmFolder(channel: string): string {
  const agent = agentOfDm(channel)
  if (!agent) throw new Error('Not a direct message')
  const row = stmt('SELECT folder, COALESCE(bot_label, label) AS label FROM channels WHERE id = ?').get(channel) as
    | { folder: string | null; label: string }
    | undefined
  if (!row) throw new Error('No such direct message')
  const folder = row.folder ?? folderOf(channel, agent, row.label)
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

/** A free note name in Claude/ (a number after it if two questions share a minute and words). */
function freeNoteName(base: string, folder: string) {
  let name = base
  for (let n = 2; fs.existsSync(path.join(NOTES_DIR, ...folder.split('/'), `${name}.md`)); n++) name = `${base} ${n}`
  return name
}

/**
 * Asks an agent: posts my question in our DM (the default agent's unless `channel` names another's)
 * and starts its answer. Returns the question's id (the thread) and, if the answer couldn't start,
 * why (the thread shows "Not answered · Try again").
 */
export async function askClaude(text: string, channel: string = AGENT): Promise<{ id: number; error: string | null }> {
  const t = text.trim()
  if (!t) throw new Error('Nothing to ask')
  if (t.length > MAX_QUESTION) throw new Error('Too long')
  if (!replyCommand()) throw new Error('Nothing answers questions here (nocha.toml’s reply)')
  if (channel === AGENT) ensureAgentChannel({ folder: false })
  const folder = dmFolder(channel)
  const id = postMessage({
    channel,
    author: 'me',
    body: t,
    note: freeNoteName(questionNoteName(t), folder),
    meta: { agent: AGENT },
  })
  try {
    await startReply(id)
    return { id, error: null }
  } catch (e) {
    return { id, error: errorText(e) }
  }
}
