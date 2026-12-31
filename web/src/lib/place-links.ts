// /:city-guide identifies a project independently of its folder and agent.
// Places in a text: `~astronomy` is a channel by its name, `/projects/balcony-garden` a folder by its whole path, as
// its address has it (lib/note-links.ts noteSlug: lower case, spaces as dashes). A folder that's a channel opens as
// one. `~projects/balcony-garden`, how folders were written before, still finds it. [[ ]] is always a note and # a tag,
// so a folder and a note of one name are told apart. A link shows what it is, not how it was written (`placeName`). Where one starts: a line's start, or after a space or `(`. Only what
// names a place is a link ("~5 km" and "/etc" aren't). Not in code, nor inside [[links]] or [text](urls). A reply that
// starts with a command (/todo: lib/commands.ts) is the command. In the page and on the server.
import { agentOfDm } from '#/lib/dm'
import { noteSlug } from '#/lib/note-links'

/** What there is to link to. `marked`: the folders that are channels, each with its channel's name. */
export type Places = { projects?: readonly { id: number; ref: string }[]; channels: readonly string[]; folders: readonly string[]; marked: readonly { folder: string; name: string }[] }

/** `byPath`: written as its folder's path, which a move changes; else as the channel's name. */
export type Place = { project?: number; channel?: string; folder?: string; byPath: boolean }
export type FindPlace = (name: string) => Place | null

/** Finds places by what's written: after the ~, or with its / (`/projects`), which is only ever a folder. */
export function placeFinder({ channels, folders, marked, projects = [] }: Places): FindPlace {
  const folderOf = new Map(marked.map((m) => [m.name, m.folder]))
  const channelOf = new Map(marked.map((m) => [m.folder.toLowerCase(), m.name]))
  const paths = new Map<string, Place>()
  for (const path of folders) {
    const key = noteSlug(path)
    if (!paths.has(key)) paths.set(key, { channel: channelOf.get(path.toLowerCase()), folder: path, byPath: true })
  }
  // After a ~, a channel's name wins over a folder at the top.
  const all = new Map(paths)
  for (const name of channels) if (agentOfDm(name) === null) all.set(name.toLowerCase(), { channel: name, folder: folderOf.get(name), byPath: false })
  const refs = new Map(projects.map((p) => ['/:' + p.ref, { project: p.id, byPath: false }]))
  return (name) => {
    if (name.startsWith('/:')) return refs.get(name.toLowerCase()) ?? null
    return (name.startsWith('/') ? paths.get(noteSlug(name.slice(1))) : all.get(noteSlug(name))) ?? null
  }
}

/** What a place is called, however it was written: a channel by its name (also from its folder's path), a folder by its path with a /. */
export function placeName(p: Place, asWritten: string) {
  if (p.channel) return p.channel
  const path = p.folder && folderName(p.folder)
  return path ? '/' + path : asWritten
}

/** A place's name as it's written in a text: a folder's has its / already, a channel's gets its ~. */
export const written = (name: string) => (name.startsWith('/') ? name : `~${name}`)

/** A ~ or / and what may be a name after it: group 1 is what's before (a line's start, space or `(`), group 2 the sign, group 3 the name, maybe with the sentence's punctuation. */
const NAME = '[\\p{L}\\p{N}_][^\\s~()[\\]<>"`*|\\\\]*'
const PLACE = new RegExp(`(^|[\\s(])(/:|[~/])(${NAME})(?!~)`, 'gmu')
const AT_START = new RegExp(`^(/:|[~/])(${NAME})(?!~)`, 'u')
/** Where one may start in a text. */
export const PLACE_START = new RegExp(`(^|[\\s(])(?:/:|[~/])(?=[\\p{L}\\p{N}_])`, 'u')

/** The name a place has (a folder's with its /), without what ends the sentence (`~football.`, `~football's`), or null. */
function named(sign: string, raw: string, find: FindPlace) {
  for (let name = raw; name; name = name.replace(/(?:[^\p{L}\p{N}]+|['’][^'’]*)$/u, '')) {
    const whole = sign === '~' ? name : sign + name
    const place = find(whole)
    if (place) return { name: whole, place }
    if (!/(?:[^\p{L}\p{N}]|['’][^'’]*)$/u.test(name)) return null
  }
  return null
}

/** The place a text starts with. */
export function placeAtStart(src: string, find: FindPlace) {
  const m = AT_START.exec(src)
  return m ? named(m[1], m[2], find) : null
}

const CODE = /```[\s\S]*?```|`[^`\n]*`/g
const LINKS = /!?\[\[[^\]\n]*\]\]|!?\[[^\]\n]*\]\([^)\n]*\)/g

/** The places in a text, each with where its sign is. */
export function placesIn(text: string, find: FindPlace): { name: string; at: number; place: Place }[] {
  if (!/[~/]/.test(text)) return []
  // Code and links blanked out (same length), so positions still match the text.
  const blank = (s: string) => s.replace(/[^\n]/g, ' ')
  const plain = text.replace(CODE, blank).replace(LINKS, blank)
  return [...plain.matchAll(PLACE)].flatMap((m) => {
    const hit = named(m[2], m[3], find)
    return hit ? [{ ...hit, at: m.index + m[1].length }] : []
  })
}

/** What to write after the / for a folder; null if its name has something a link can't hold. */
export function folderName(path: string) {
  const name = noteSlug(path)
  return new RegExp(`^${NAME}$`, 'u').test(name) && /[\p{L}\p{N}_]$/u.test(name) ? name : null
}

/** A text with its folder links pointed at where a moved folder is now; a channel by its name still finds it. */
export function retargetPlaces(text: string, find: FindPlace, from: string, to: string) {
  const inside = from.toLowerCase() + '/'
  let out = ''
  let done = 0
  for (const { name, at, place } of placesIn(text, find)) {
    const f = place.folder
    if (!place.byPath || !f || !(f.toLowerCase() + '/').startsWith(inside)) continue
    const now = folderName(to + f.slice(from.length))
    const next = now && (name.startsWith('/') ? '/' + now : now)
    if (!next || next === name) continue
    out += text.slice(done, at) + written(next)
    done = at + written(name).length
  }
  return out + text.slice(done)
}
