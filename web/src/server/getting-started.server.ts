// The Getting started channel: a folder of a few posts (getting-started.md, one per heading), each about one thing in Nocha
// and asking to try it. A new install gets it once: at its first start when the install asked for the notes folder,
// else when it's settled how its notes are kept (welcome.server.ts). Nothing is written in someone's vault before. Removed, it stays away, unless asked for in Help. Server only.
import fs from 'node:fs'
import path from 'node:path'
import { NOCHA_ICON } from '#/lib/dm'
import { ymd } from '#/lib/dates'
import { setChannel } from './channel-folders.server'
import { stmt } from './db.server'
import { syncFeeds } from './feeds.server'
import { filesChanged } from './attachments.server'
import PDF from './getting-started-example.pdf?raw'
import PICTURE from './getting-started-example.svg?raw'
import POSTS from './getting-started.md?raw'
import { beginLook } from './look-around.server'
import { postMessage } from './messages.server'
import { NOTES_DIR, createFolder, hashOf, readNoteFile, writeChannelMark } from './notes.server'
import { ROOT } from './paths.server'
import { store, stored } from './settings.server'

const FOLDER = 'Getting started'
const CHANNEL = 'getting_started_channel'
// Written once. The name is from when it was a single note, Start here: an install that got that isn't new.
const WRITTEN = () => path.join(ROOT, 'state', 'start-here')

/** The files one of the posts shows, beside it in its folder, so they go when it's removed. Both are plain text. */
const EXAMPLES: Record<string, string> = { 'Nocha example.svg': PICTURE, 'Nocha example.pdf': PDF }

function writeExamples(folder: string) {
  for (const [name, text] of Object.entries(EXAMPLES)) {
    const file = path.join(NOTES_DIR, folder, name)
    if (!fs.existsSync(file)) fs.writeFileSync(file, text)
  }
  filesChanged()
}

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

/** Every wording of a post that was ever in getting-started.md (wordingOf): a note with one of these has nothing of yours in it.
 * Changing a post? Add its new hash, and keep the old ones (tests/getting-started.test.ts says which is missing). */
const WORDINGS = new Set<string>([
  'c883ee60726afbc6',
  '9d2851a3c1b2c4bf',
  'c1c2b49b3035c6a6',
  'ea6c36b7c44eed09',
  'f695d07692cdffb9',
  '80b880f33071cbc9',
  '3e770db218c58c4b',
  '0db612c715874192',
  'ecc700ac4eab8b91',
  '8d2cc23656dec53f',
  'c12e13bf9b7dd2fe',
])
/** A post's text whatever its day, which its links have. */
export const wordingOf = (text: string, day: string) => hashOf(text.trim().replaceAll(day, 'DAY'))
export const isOurs = (text: string, day: string) => WORDINGS.has(wordingOf(text, day))

/** The day of the posts in this folder, when it's the Getting started of a Nocha before this one: at least one of its posts is
 * there, whatever else is (a reply's Threads/, notes of yours). Today for an empty folder. Null: a folder of yours, leave it alone. */
function dayOfPosts(folder: string) {
  const dir = path.join(NOTES_DIR, folder)
  try {
    if (!fs.lstatSync(dir).isDirectory()) return null
    const files = fs.readdirSync(dir).filter((n) => n !== '.channel' && n !== '.DS_Store')
    if (!files.length) return ymd(new Date())
    const days = files.flatMap((n) => /^\d{4}-\d{2}-\d{2}(?= )/.exec(n) ?? [])
    const names = (d: string) => gettingStartedPosts(d).map((p) => `${p.note}.md`).filter((n) => files.includes(n))
    const day = days.sort().reverse().find((d) => names(d).length > 0)
    return day && names(day).every((n) => fs.lstatSync(path.join(dir, n)).isFile()) ? day : null
  } catch {
    return null // it can't be read: not ours to say
  }
}

/** The first of Getting started, Getting started 2, … that no folder at the top has, whatever its case, or, with `reuse`, that a
 * Nocha before this one made (`day`: its posts'). */
function pickFolder(reuse: boolean): { folder: string; day: string | null } {
  const taken = new Map(fs.readdirSync(NOTES_DIR).map((n) => [n.toLowerCase(), n]))
  for (let n = 1; ; n++) {
    const folder = n === 1 ? FOLDER : `${FOLDER} ${n}`
    const there = taken.get(folder.toLowerCase())
    if (!there) return { folder, day: null }
    const day = reuse ? dayOfPosts(there) : null
    if (day) return { folder: there, day }
  }
}

/** Writes the channel, unless it's there. */
export function writeGettingStarted(): Channel {
  syncFeeds()
  const there = gettingStarted()
  if (there) return there
  const old = row()
  // Reused only by a Nocha that never had one: a new one, on the notes of one before (install.sh, Start fresh).
  const { folder, day } = pickFolder(!old)
  if (!day) createFolder(folder)
  // Removed before: its channel again, if that still has this folder's name.
  if (old?.folder === folder) {
    writeChannelMark(folder, old.id)
    syncFeeds()
  } else setChannel(folder, true)
  // Reused, it was tagged already: its channel and posts are read in now, whatever was seen before.
  if (day) syncFeeds({ force: true })
  const { id } = stmt('SELECT id FROM channels WHERE folder = ?').get(folder) as { id: string }
  store(CHANNEL, id)
  const posts = gettingStartedPosts(day ?? undefined)
  // Reused, its notes are there as posts of yours (syncFeeds): Nocha's again, in the same notes, with today's wording, but for
  // one you wrote in, which keeps its text.
  if (day)
    for (const p of posts) {
      const note = `${folder}/${p.note}`
      const text = readNoteFile(note)?.trim()
      if (!text) continue
      stmt('UPDATE messages SET job_hash = ? WHERE note_id = ?').run(hashOf(text), note)
      if (!isOurs(text, day)) p.body = text
    }
  writeExamples(folder)
  const now = Date.now()
  posts.forEach((p, i) =>
    postMessage({ channel: id, author: 'nocha', authorName: 'Nocha', authorIcon: NOCHA_ICON, note: p.note, body: p.body, createdAt: now - (posts.length - i) * 1000 }),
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
