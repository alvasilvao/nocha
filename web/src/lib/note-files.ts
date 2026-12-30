// Files shown in a note or a post (a picture, a 📎 link: server/markdown.server.ts fileHtml): their address, and
// how one is named beside the page: ?side=file:<its path in the vault, as in its address>.
const SERVED = '/api/file/'
const SIDE = 'file:'

/** The links the server draws for files. */
export const FILE_LINK = 'a.file-image, a.file-link'

export type ShownFile = { path: string; name: string; folder: string; url: string }

/** The file at an address (/api/file/…), or null if it isn't one. */
export function fileAt(pathname: string): ShownFile | null {
  if (!pathname.startsWith(SERVED)) return null
  try {
    const parts = pathname.slice(SERVED.length).split('/').map(decodeURIComponent)
    // What's in ?side can come from any link: only a path that stays under /api/file.
    if (parts.some((p) => !p || p === '.' || p === '..' || /[/\\]/.test(p))) return null
    return { path: parts.join('/'), name: parts.at(-1)!, folder: parts.slice(0, -1).join('/'), url: SERVED + parts.map(encodeURIComponent).join('/') }
  } catch {
    return null
  }
}

/** ?side for a file, and back (null: it's a note's). */
export const fileSide = (file: ShownFile) => SIDE + file.url.slice(SERVED.length)
export const isFileSide = (side: string) => side.startsWith(SIDE)
export const sideFile = (side: string) => (isFileSide(side) ? fileAt(SERVED + side.slice(SIDE.length)) : null)

export type FileKind = 'image' | 'video' | 'audio' | 'page'
const KINDS: [RegExp, FileKind][] = [
  [/\.(png|jpe?g|gif|webp|avif|svg|heic)$/i, 'image'],
  [/\.(mp4|mov)$/i, 'video'],
  [/\.(mp3|m4a|wav)$/i, 'audio'],
  [/\.(pdf|txt)$/i, 'page'],
]
/** How a browser shows it; undefined for one it only downloads (routes/api/file.$.ts). */
export const fileKind = (name: string) => KINDS.find(([of]) => of.test(name))?.[1]

/** A [[target]] that may name a file: it has an extension that isn't .md, nor only digits ([[Version 1.2]] is a note). */
export const mayBeFile = (note: string) => /\.(?=\d*[a-z])[a-z0-9]{1,5}$/i.test(note) && !/\.md$/i.test(note)

/** Downloads it, also one the browser would show. */
export function downloadFile(file: ShownFile) {
  const a = Object.assign(document.createElement('a'), { href: file.url, download: file.name })
  document.body.append(a)
  a.click()
  a.remove()
}
