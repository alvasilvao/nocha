// Pictures and files in the vault, as Obsidian keeps them: a file pasted or dropped in Nocha goes in
// the attachments folder (nocha.toml's [folders] attachments, 'Attachments'), and a note shows it with
// `![[name.png]]` (markdown.server.ts). They're served at /api/file/<path in the vault>
// (routes/api/file.$.ts), only from inside the vault and never from a hidden folder. Server only.
import fs from 'node:fs'
import path from 'node:path'
import { withoutDots } from '#/lib/note-links'
import { HttpError } from './http.server'
import { NOTES_DIR, checkInVault, markChanged } from './notes.server'
import { folders } from './paths.server'

/** The biggest file taken. */
export const MAX_ATTACHMENT = 25 * 1024 * 1024

/** What each kind of file is served as. Anything else downloads (application/octet-stream). */
const TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  heic: 'image/heic',
  pdf: 'application/pdf',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  txt: 'text/plain; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
}
/** A file's extension from its type, for a paste with no name (a screenshot is 'image.png' or none). */
const EXT_OF: Record<string, string> = Object.fromEntries(
  Object.entries(TYPES).filter(([ext]) => ext !== 'jpeg').map(([ext, type]) => [type.split(';')[0], ext]),
)

export const isImageName = (name: string) => /\.(png|jpe?g|gif|webp|avif|svg|heic)$/i.test(name)

export const typeOf = (name: string) => TYPES[path.extname(name).slice(1).toLowerCase()] ?? 'application/octet-stream'

const pad = (n: number) => String(n).padStart(2, '0')
const stamp = (d: Date) =>
  `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`

/**
 * A safe file name from what the browser said: no folders, no characters that break a [[link]] or a
 * path, not hidden. A pasted picture with no real name gets Obsidian's: 'Pasted image 20261218134500.png'.
 */
export function cleanFileName(raw: string, type: string, now = new Date()) {
  const base = path.basename(raw.replace(/\\/g, '/'))
  let name = base
    .normalize('NFC')
    // eslint-disable-next-line no-control-regex -- control characters are what this takes out
    .replace(/[\\/:*?"<>|#^[\]\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .slice(0, 120)
  const wantExt = EXT_OF[type.split(';')[0].trim().toLowerCase()]
  // "image.png" is what iOS and browsers call any pasted picture.
  if (!name || /^image\.(png|jpe?g|gif|webp)$/i.test(name)) name = `Pasted image ${stamp(now)}`
  if (!path.extname(name) && wantExt) name += '.' + wantExt
  if (!path.extname(name)) name += '.bin'
  return name
}

/** Where a vault path is on disk, or null when it would leave the vault or go into a hidden folder. */
export function vaultFile(rel: string) {
  const segs = rel.split('/').filter((s) => s !== '')
  if (!segs.length || segs.some((s) => s === '.' || s === '..' || s.startsWith('.'))) return null
  const file = path.resolve(NOTES_DIR, ...segs)
  return file.startsWith(path.resolve(NOTES_DIR) + path.sep) ? file : null
}

/** A vault file to serve: in the vault even after links are followed (a link mustn't lead out of it). */
export function servableFile(rel: string) {
  const file = vaultFile(rel)
  if (!file || file.toLowerCase().endsWith('.md')) return null
  try {
    const real = fs.realpathSync(file)
    const root = fs.realpathSync(NOTES_DIR)
    if (!real.startsWith(root + path.sep) || real.split(path.sep).some((s) => s.startsWith('.'))) return null
    return fs.statSync(real).isFile() ? real : null
  } catch {
    return null
  }
}

/** Saves a file into the attachments folder under a name not taken yet ('x.png', 'x 1.png', …). Returns its path in the vault. */
export function saveAttachment(rawName: string, type: string, bytes: Buffer, now = new Date()) {
  if (!bytes.length) throw new HttpError('The file is empty', 400)
  if (bytes.length > MAX_ATTACHMENT) throw new HttpError('Too large (25 MB at most)', 413)
  if (rawName.toLowerCase().endsWith('.md')) throw new HttpError('That’s a note: add it as a note instead', 400)
  const folder = folders().attachments
  const dir = vaultFile(folder)
  if (!dir) throw new HttpError('The attachments folder isn’t in the vault (nocha.toml)', 500)
  checkInVault(path.join(dir, 'upload'))
  fs.mkdirSync(dir, { recursive: true })
  const name = cleanFileName(rawName, type, now)
  const ext = path.extname(name)
  const stem = name.slice(0, -ext.length)
  for (let n = 0; n < 1000; n++) {
    const candidate = n ? `${stem} ${n}${ext}` : name
    try {
      // 'wx': fails if it's there, so two uploads at once never overwrite each other.
      fs.writeFileSync(path.join(dir, candidate), bytes, { flag: 'wx' })
      return { path: `${folder}/${candidate}`, name: candidate }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
    }
  }
  throw new HttpError('Too many files with that name', 409)
}

// ── Finding a file by its name, as Obsidian does ────────────────────────────────────────

let files: { at: number; byName: Map<string, string[]> } | null = null
const FILES_MAX_AGE_MS = 15_000

function walkFiles(dir: string, rel: string, out: Map<string, string[]>) {
  let items: fs.Dirent[]
  try {
    items = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const d of items) {
    if (d.name.startsWith('.')) continue
    const relPath = rel ? `${rel}/${d.name}` : d.name
    if (d.isDirectory()) walkFiles(path.join(dir, d.name), relPath, out)
    else if (d.isFile() && !d.name.endsWith('.md')) {
      const key = d.name.toLowerCase()
      out.set(key, [...(out.get(key) ?? []), relPath])
    }
  }
}

/** Forget the file lists (a file was just added): this one, and the folders' pages'. */
export const filesChanged = () => {
  files = null
  markChanged()
}

/**
 * A file named in `![[target]]`: a path in the vault ('Attachments/x.png'), else a name found anywhere
 * (in the attachments folder first, then the shortest path), ignoring case. Null when there's none.
 */
export function findFile(target: string): string | null {
  // ../Attachments/x.png, written from its note: by the end of its path, too.
  const t = withoutDots(target.trim())
  if (!t) return null
  if (t.includes('/')) {
    const f = vaultFile(t)
    if (f && fs.existsSync(f) && fs.statSync(f).isFile()) return t
  }
  if (!files || Date.now() - files.at > FILES_MAX_AGE_MS) {
    const byName = new Map<string, string[]>()
    walkFiles(NOTES_DIR, '', byName)
    files = { at: Date.now(), byName }
  }
  const hits = files.byName.get(path.basename(t).toLowerCase()) ?? []
  const lower = t.toLowerCase()
  const ends = hits.filter((h) => h.toLowerCase() === lower || h.toLowerCase().endsWith('/' + lower))
  if (!ends.length) return null
  const attachments = folders().attachments.toLowerCase() + '/'
  return ends.find((h) => h.toLowerCase().startsWith(attachments)) ?? ends.sort((a, b) => a.length - b.length)[0]
}

/** The address a file in the vault is served at. */
export const fileUrl = (rel: string) => '/api/file/' + rel.split('/').map(encodeURIComponent).join('/')
