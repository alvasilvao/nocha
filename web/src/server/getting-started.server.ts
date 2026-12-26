// The Getting started channel: a folder of a few posts (getting-started.md, one per heading), each about one thing in Nocha
// and asking to try it. A new install gets it once: at its first start when the install asked for the notes folder,
// else when it's settled how its notes are kept (welcome.server.ts). Nothing is written in someone's vault before. Removed, it stays away, unless asked for in Help. Server only.
import fs from 'node:fs'
import path from 'node:path'
import { ymd } from '#/lib/dates'
import { setChannel } from './channel-folders.server'
import { stmt } from './db.server'
import { syncFeeds } from './feeds.server'
import POSTS from './getting-started.md?raw'
import { beginLook } from './look-around.server'
import { postMessage } from './messages.server'
import { NOTES_DIR, createFolder, writeChannelMark } from './notes.server'
import { ROOT } from './paths.server'
import { store, stored } from './settings.server'

const FOLDER = 'Getting started'
const CHANNEL = 'getting_started_channel'
// Written once. The name is from when it was a single note, Start here: an install that got that isn't new.
const WRITTEN = () => path.join(ROOT, 'state', 'start-here')

/** The posts, in order; their notes are named by day and title, which puts them in the channel's timeline. */
export function gettingStartedPosts(day = ymd(new Date())) {
  const posts = POSTS.trim()
    .split(/^(?=# )/m)
    .map((body) => ({ title: body.slice(2, body.indexOf('\n')).replace(/\p{Extended_Pictographic}/gu, '').trim(), body: body.trim() }))
  const link = (body: string) => posts.reduce((b, p) => b.replaceAll(`[[${p.title}]]`, `[[${day} ${p.title}|${p.title}]]`), body)
  return posts.map((p) => ({ note: `${day} ${p.title}`, body: link(p.body) }))
}

type Channel = { id: string; name: string; folder: string }
const row = () => {
  const id = stored(CHANNEL)
  return id === undefined ? undefined : (stmt('SELECT id, name, folder FROM channels WHERE id = ?').get(id) as Channel | undefined)
}
const folderThere = (folder: string) => fs.existsSync(path.join(NOTES_DIR, ...folder.split('/'), '.channel'))

/** The channel, while its folder is there (also moved or renamed). */
export function gettingStarted(): Channel | null {
  const ch = row()
  return ch?.folder && folderThere(ch.folder) ? ch : null
}

/** A name no folder at the top has, whatever its case. */
function freeFolder() {
  const taken = new Set(fs.readdirSync(NOTES_DIR).map((n) => n.toLowerCase()))
  let folder = FOLDER
  for (let n = 2; taken.has(folder.toLowerCase()); n++) folder = `${FOLDER} ${n}`
  return folder
}

/** Writes the channel, unless it's there. */
export function writeGettingStarted(): Channel {
  syncFeeds()
  const there = gettingStarted()
  if (there) return there
  const old = row()
  const folder = createFolder(freeFolder())
  // Removed before: its channel again, if that still has this folder's name.
  if (old?.folder === folder) {
    writeChannelMark(folder, old.id)
    syncFeeds()
  } else setChannel(folder, true)
  const { id } = stmt('SELECT id FROM channels WHERE folder = ?').get(folder) as { id: string }
  store(CHANNEL, id)
  const posts = gettingStartedPosts()
  const now = Date.now()
  posts.forEach((p, i) =>
    postMessage({ channel: id, author: 'nocha', authorName: 'Nocha', authorIcon: '👋', note: p.note, body: p.body, createdAt: now - (posts.length - i) * 1000 }),
  )
  return gettingStarted()!
}

/** For a new install, once: the channel, and Look around in Finish setting up. */
export function welcomeWithChannel() {
  if (fs.existsSync(WRITTEN())) return
  fs.mkdirSync(path.dirname(WRITTEN()), { recursive: true })
  fs.writeFileSync(WRITTEN(), new Date().toISOString() + '\n')
  if (fs.existsSync(path.join(NOTES_DIR, 'Start here.md'))) return
  writeGettingStarted()
  beginLook()
}
