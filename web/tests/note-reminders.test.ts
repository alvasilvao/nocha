// "Remind me" on a note: it follows the note, is pushed once, and is done once the note is opened.
import { describe, expect, it } from 'vitest'
import { listNotifications } from '#/server/notifications.server'
import { createNote, renameFolder, renameNote } from '#/server/notes.server'
import { clearDueNoteReminder, fireDue, noteReminders, setNoteReminder } from '#/server/reminders.server'
import { vault } from './helpers'

describe('note reminders', () => {
  it('follow a rename and a folder rename, and go when the name is taken anew', () => {
    vault({ 'Plans/Trip': 'x' })
    const at = Date.now() + 3_600_000
    setNoteReminder('Plans/Trip', at)
    renameNote('Plans/Trip', 'Plans/Holiday')
    renameFolder('Plans', 'Later')
    expect(noteReminders()).toEqual({ 'Later/Holiday': at })
    setNoteReminder('Later/Holiday', null)
    expect(noteReminders()).toEqual({})
    expect(() => setNoteReminder('Nope', at)).toThrow()
    expect(() => setNoteReminder('Later/Holiday', Date.now() - 3_600_000)).toThrow()
  })

  it('fires once, stays while pending, and is done when the due note is opened', async () => {
    vault({})
    createNote('Call', 'x')
    setNoteReminder('Call', Date.now() + 3_600_000)
    clearDueNoteReminder('Call')
    expect(noteReminders().Call).toBeDefined()
    setNoteReminder('Call', Date.now())
    await fireDue()
    await fireDue()
    expect(listNotifications().filter((n) => n.body === 'Call')).toHaveLength(1)
    clearDueNoteReminder('Call')
    expect(noteReminders()).toEqual({})
  })
})
