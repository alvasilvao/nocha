// Claude in Nocha. Server only.
//
// A question I ask is a post of mine in #claude, kept as a note in Claude/ (a top-level folder
// tagged as the channel, not under Jobs/: these aren't job results). Claude answers in its thread:
// the question is its own "reply" for bin/bot-reply (threads.server.ts startReply), which runs in
// the notes vault with its rules (~/notes/.claude/). Follow-ups are replies, as in any bot thread.
import fs from 'node:fs'
import path from 'node:path'
import { stmt } from './db.server'
import { safeName } from './feeds.server'
import { postMessage } from './messages.server'
import { NOTES_DIR, writeChannelMark } from './notes.server'
import { startReply } from './threads.server'
import { hm, ymd } from '#/lib/dates'
import { errorText } from '#/lib/errors'
import { folders, replyCommand } from './paths.server'

export const AGENT = 'claude'
const AGENT_FOLDER = folders().claude // nocha.toml's [folders]
const INFO = { name: 'claude', icon: '✳️', label: 'Claude' }
export const MAX_QUESTION = 20_000

/** The #claude channel, and with `folder` its folder (Claude/, tagged): the folder is made with the
 *  first question, not before, so a new install writes nothing in the vault until it's asked to.
 *  Returns the folder, or null while there's none. */
export function ensureAgentChannel(opts: { folder: false }): string | null
export function ensureAgentChannel(opts?: { folder?: true }): string
export function ensureAgentChannel({ folder: make = true }: { folder?: boolean } = {}) {
  stmt(
    `INSERT INTO channels (id, name, icon, label, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`,
  ).run(AGENT, INFO.name, INFO.icon, INFO.label, Date.now())
  const folder = stmt('SELECT folder FROM channels WHERE id = ?', true).get(AGENT) as string | null
  if (folder || !make) return folder
  fs.mkdirSync(path.join(NOTES_DIR, AGENT_FOLDER), { recursive: true })
  writeChannelMark(AGENT_FOLDER, AGENT)
  stmt('UPDATE channels SET folder = ? WHERE id = ?').run(AGENT_FOLDER, AGENT)
  return AGENT_FOLDER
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
 * Asks Claude: posts my question in #claude and starts its answer. Returns the question's id (the
 * thread) and, if the answer couldn't start, why (the thread shows "Not answered · Try again").
 */
export async function askClaude(text: string): Promise<{ id: number; error: string | null }> {
  const t = text.trim()
  if (!t) throw new Error('Nothing to ask')
  if (t.length > MAX_QUESTION) throw new Error('Too long')
  if (!replyCommand()) throw new Error('Nothing answers questions here (nocha.toml’s reply)')
  const folder = ensureAgentChannel()
  const id = postMessage({
    channel: AGENT,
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
