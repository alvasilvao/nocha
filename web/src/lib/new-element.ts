// What the note editor's drawn parts (checkboxes, chips, cards) are made with: the page's document, or on the server, which
// draws a note as the editor will (server/note-html.server.ts), one of its own.
let own: Document | undefined

export const newElement = <K extends keyof HTMLElementTagNameMap>(tag: K): HTMLElementTagNameMap[K] => (own ?? document).createElement(tag)

/** Runs `draw` with this document. Nothing in it may wait. */
export function withDocument<T>(doc: Document, draw: () => T): T {
  own = doc
  try {
    return draw()
  } finally {
    own = undefined
  }
}
