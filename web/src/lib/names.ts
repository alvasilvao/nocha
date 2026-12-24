// Names made safe for where they go: a channel's, a folder's or a note's.

/** A name as a channel's: lower case, dashes. */
export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/** A name a folder or note can have: without the characters links can't hold, nor a dot in front. */
export const safeName = (s: string) =>
  s
    .replace(/[\\/:*?"<>|#^[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
