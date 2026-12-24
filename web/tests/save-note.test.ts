// "Save as note" (server/save-note.server.ts).
import { describe, expect, it } from 'vitest'
import { postMessage } from '#/server/messages.server'
import { readNoteFile } from '#/server/notes.server'
import { saveAsNote } from '#/server/save-note.server'

describe('saveAsNote', () => {
  it('writes the message to Saved/ with where it came from, never over a note', () => {
    const m = postMessage({ channel: 'save-t', body: '# Trip: to/from [Oslo](https://example.com)?\n\nTake the train.' })
    const id = saveAsNote(m)
    expect(id).toBe('Saved/Trip to from Oslo')
    const text = readNoteFile(id)!
    expect(text).toMatch(/^---\nsource: ".+"\n---\n\n# Trip/)
    expect(text).toContain('Take the train.')
    expect(saveAsNote(m)).toBe('Saved/Trip to from Oslo 2')
  })

  it('refuses a message that is not there', () => {
    expect(() => saveAsNote(999_999)).toThrow(/No such/)
  })
})
