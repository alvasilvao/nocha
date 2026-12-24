// Which version of a note an editor is on, and whether a version the page then loads is news to it.
// A page reload can arrive late: started before a save, delivered after it. Taking that in would
// put back the text from before the save, which the next save then writes over the file.

/** `at`: the server's stamp of when this was read or saved (server/hash.server.ts `readStamp`). */
export type NoteVersion = { hash: string; at: number }

export function trackVersion(first: NoteVersion) {
  let { hash, at } = first
  // Versions this editor has moved past: not news again, whenever they were read.
  const past = new Set<string>()
  return {
    get hash() {
      return hash
    },
    /** The editor is now on this version: taken in, or what a save left in the file. */
    moveTo(v: NoteVersion) {
      if (v.hash !== hash) past.add(hash)
      hash = v.hash
      at = Math.max(at, v.at)
    },
    /** A loaded version: true if it's a change made elsewhere, to be taken in (then `moveTo` it). */
    isNews(v: NoteVersion) {
      if (v.hash === hash) {
        at = Math.max(at, v.at)
        return false
      }
      // Read before the version here: old news, even if the editor never held it (an outside
      // change that a save then merged in).
      return v.at >= at && !past.has(v.hash)
    },
  }
}
