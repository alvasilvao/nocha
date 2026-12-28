// ~places in a text: `~astronomy` is a channel by its name, `~projects/balcony-garden` a folder by its whole path, as
// its address has it (lib/note-links.ts noteSlug: lower case, spaces as dashes). A folder that's a channel opens as
// one. [[ ]] is always a note and # a tag, so a folder and a note of one name are told apart. Where one starts: a
// line's start, or after a space or `(`. Only what names a place is a link ("~5 km" isn't). Not in code, nor
// inside [[links]] or [text](urls). In the page and on the server.
import { agentOfDm } from '#/lib/dm'
import { noteSlug } from '#/lib/note-links'

/** What there is to link to. `marked`: the folders that are channels, each with its channel's name. */
export type Places = { channels: readonly string[]; folders: readonly string[]; marked: readonly { folder: string; name: string }[] }

/** `byPath`: written as its folder's path, which a move changes; else as the channel's name. */
export type Place = { channel?: string; folder?: string; byPath: boolean }
export type FindPlace = (name: string) => Place | null

/** Finds places by what's written after the ~. */
export function placeFinder({ channels, folders, marked }: Places): FindPlace {
  const folderOf = new Map(marked.map((m) => [m.name, m.folder]))
  const channelOf = new Map(marked.map((m) => [m.folder.toLowerCase(), m.name]))
  const all = new Map<string, Place>()
  for (const path of folders) {
    const key = noteSlug(path)
    if (!all.has(key)) all.set(key, { channel: channelOf.get(path.toLowerCase()), folder: path, byPath: true })
  }
  // A channel's name wins over a folder at the top.
  for (const name of channels) if (agentOfDm(name) === null) all.set(name.toLowerCase(), { channel: name, folder: folderOf.get(name), byPath: false })
  return (name) => all.get(noteSlug(name)) ?? null
}

/** A ~ and what may be a name after it: group 1 is what's before (a line's start, space or `(`), group 2 the name, maybe with the sentence's punctuation. */
const NAME = '[\\p{L}\\p{N}_][^\\s~()[\\]<>"`*|\\\\]*'
const PLACE = new RegExp(`(^|[\\s(])~(${NAME})(?!~)`, 'gmu')
const AT_START = new RegExp(`^~(${NAME})(?!~)`, 'u')
/** Where one may start in a text. */
export const PLACE_START = new RegExp(`(^|[\\s(])~(?=[\\p{L}\\p{N}_])`, 'u')

/** The name a place has, without what ends the sentence (`~football.`, `~football's`), or null. */
function named(raw: string, find: FindPlace) {
  for (let name = raw; name; name = name.replace(/(?:[^\p{L}\p{N}]+|['’][^'’]*)$/u, '')) {
    const place = find(name)
    if (place) return { name, place }
    if (!/(?:[^\p{L}\p{N}]|['’][^'’]*)$/u.test(name)) return null
  }
  return null
}

/** The place a text starts with. */
export function placeAtStart(src: string, find: FindPlace) {
  const m = AT_START.exec(src)
  return m ? named(m[1], find) : null
}

const CODE = /```[\s\S]*?```|`[^`\n]*`/g
const LINKS = /!?\[\[[^\]\n]*\]\]|!?\[[^\]\n]*\]\([^)\n]*\)/g

/** The places in a text, each with where its ~ is. */
export function placesIn(text: string, find: FindPlace): { name: string; at: number; place: Place }[] {
  if (!text.includes('~')) return []
  // Code and links blanked out (same length), so positions still match the text.
  const blank = (s: string) => s.replace(/[^\n]/g, ' ')
  const plain = text.replace(CODE, blank).replace(LINKS, blank)
  return [...plain.matchAll(PLACE)].flatMap((m) => {
    const hit = named(m[2], find)
    return hit ? [{ ...hit, at: m.index + m[1].length }] : []
  })
}

/** What to write after the ~ for a folder; null if its name has something a link can't hold. */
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
    if (!now || now === name) continue
    out += text.slice(done, at + 1) + now
    done = at + 1 + name.length
  }
  return out + text.slice(done)
}
