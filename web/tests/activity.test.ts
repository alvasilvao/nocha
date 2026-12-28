// The Activity page: what counts as written (lib/words.ts, lib/pasted.ts), where it's counted (server/written.server.ts)
// and what a day shows (server/activity.server.ts).
import { beforeEach, describe, expect, it } from 'vitest'
import { countWords, messageWords, wordsAdded } from '#/lib/words'
import { forgetPastes, noteCut, notePaste, pastedWords } from '#/lib/pasted'
import { factsOf, shadeOf, weeksTo } from '#/lib/activity'
import { ymd } from '#/lib/dates'
import { activityDay, activityDays } from '#/server/activity.server'
import { db, stmt } from '#/server/db.server'
import { postMessage } from '#/server/messages.server'
import { saveBody } from '#/server/note-actions.server'
import { hashOf, renameFolder, renameNote, trashNote } from '#/server/notes.server'
import { addMyTodo, addTodo, allTodos, rewriteTodo, setTodoDone } from '#/server/todos.server'
import { saveCaptureText, undoCapture } from '#/server/voice.server'
import { read, vault } from './helpers'

const today = ymd(new Date())
const PASTE = 'one two three four five six seven eight nine ten'
const save = (id: string, body: string, pasted?: number) => {
  const was = read(id)!
  return saveBody({ id, body, baseHash: hashOf(was), baseBody: was, pasted, key: undefined })
}
const note = (id: string) => activityDay(today).notes.find((n) => n.id === id)
const counts = () => activityDays(today, today)[0]

beforeEach(() => {
  vault({ 'Ideas/Trip': 'Berlin in May\n', 'Ideas/Boat': 'Blue\n' })
  db.exec('DELETE FROM written; DELETE FROM messages')
  forgetPastes()
})

describe('words', () => {
  it('leaves out what Markdown, dates and links add', () => {
    expect(countWords('## Two words\n\n- [ ] call the dentist 📅 2026-12-20 14:00-15:00 🔔 30m 🔁 every week\n')).toBe(5)
    expect(countWords('- 09:12 don’t forget [Some page title](https://example.com/a-b) https://example.com ![[picture.png]] [[Trip]]')).toBe(3)
    expect(countWords('日本語 två år')).toBe(5)
  })
  it('a line moved or a to-do ticked adds none, a line taken away takes some off', () => {
    expect(wordsAdded('a b\nc d\ne', 'c d\ne\na b')).toBe(0)
    expect(wordsAdded('x\n- [ ] milk and eggs\n', 'x\n- [x] milk and eggs ✅ 2026-12-28\n')).toBe(0)
    expect(wordsAdded('one two\nthree\n', 'three\n')).toBe(-2)
    expect(wordsAdded('---\ntags: [a]\n---\nhi', '---\ntags: [a, b, c]\n---\nhi there')).toBe(1)
  })
  it('a quote in a message isn’t mine', () => expect(messageWords('> their long words\n\nI agree')).toBe(2))
})

describe('pasted', () => {
  it('counts a long paste, not a short one', () => {
    notePaste(PASTE)
    notePaste('Emma Berg')
    expect(pastedWords('', `See: ${PASTE} Emma Berg`)).toBe(10)
  })
  it('takes it off when it’s undone, not when it’s edited', () => {
    notePaste(PASTE)
    expect(pastedWords(`Hi ${PASTE}`, 'Hi ')).toBe(-10)
    expect(pastedWords(PASTE, PASTE.replace('five', 'FIVE'))).toBe(0)
  })
  it('what was cut is only moved', () => {
    noteCut(PASTE)
    notePaste(PASTE)
    expect(pastedWords('', PASTE)).toBe(0)
  })
})

describe('a day', () => {
  it('counts a note once however often it’s saved, and text written again once', () => {
    save('Ideas/Trip', 'Berlin in May\nBook the train\n')
    save('Ideas/Trip', 'Berlin in May\n')
    save('Ideas/Trip', 'Berlin in May\nBook the train\n')
    expect(note('Ideas/Trip')?.words).toBe(3)
    expect(counts()).toMatchObject({ notes: 1, noteWords: 3 })
  })
  it('taking words away is still a note written in, never below 0', () => {
    save('Ideas/Trip', 'Berlin\n')
    expect(note('Ideas/Trip')?.words).toBe(0)
    expect(shadeOf(counts(), 'all')).toBe(1)
  })
  it('keeps what was pasted apart', () => {
    save('Ideas/Trip', `Berlin in May\nSee ${PASTE}\n`, 10)
    expect(note('Ideas/Trip')).toMatchObject({ words: 1, pasted: 10 })
  })
  it('a save merged with someone else’s change counts only mine', () => {
    const base = read('Ideas/Trip')!
    save('Ideas/Trip', `A new line of theirs\n\n${base}`)
    db.exec('DELETE FROM written')
    saveBody({ id: 'Ideas/Trip', body: `${base}\nmine\n`, baseHash: hashOf(base), baseBody: base, key: undefined })
    expect(note('Ideas/Trip')?.words).toBe(1)
  })
  it('follows a renamed note and still has a deleted one', () => {
    save('Ideas/Trip', 'Berlin in May again\n')
    renameNote('Ideas/Trip', 'Ideas/Berlin')
    expect(note('Ideas/Berlin')).toMatchObject({ words: 1, there: true })
    renameFolder('Ideas', 'Plans')
    expect(note('Plans/Berlin')?.words).toBe(1)
    trashNote('Plans/Berlin')
    expect(note('Plans/Berlin')?.there).toBe(false)
  })
  it('counts a capture until it’s undone, and my to-dos but not one from a post', () => {
    const c = saveCaptureText('sunny day outside', 'today')
    expect(counts().noteWords).toBe(3)
    undoCapture(c.id, c.line)
    expect(counts().noteWords).toBe(0)
    addTodo('Arsenal beat Chelsea')
    addMyTodo('buy milk')
    expect(counts().noteWords).toBe(2)
  })
  it('a to-do changed counts its new words; ticked, it’s done that day', () => {
    addTodo('buy milk')
    const t = allTodos().find((x) => x.text === 'buy milk')!
    const { raw } = rewriteTodo(t.noteId, t.line, t.raw, () => 'buy milk and bread')
    expect(counts().noteWords).toBe(2)
    setTodoDone(t.noteId, t.line, raw, true)
    expect(counts()).toMatchObject({ todos: 1, noteWords: 2 })
    expect(activityDay(today).todos[0].text).toBe('buy milk and bread')
  })
  it('has my replies and questions once each, without their notes; others’ posts aren’t counted', () => {
    const post = postMessage({ channel: 'cycling', body: 'Race today, a long one' })
    postMessage({ channel: 'cycling', author: 'me', body: 'Nice, thanks', threadId: post })
    postMessage({ channel: 'cycling', author: 'me', body: `why ${PASTE}`, note: 'q', meta: { agent: 'claude', pasted: 10 } })
    expect(counts()).toMatchObject({ messages: 2, messageWords: 3, notes: 0 })
    const d = activityDay(today)
    expect(d.posts.map((p) => p.text)).toEqual(['Race today, a long one'])
    expect(d.messages.find((m) => m.pasted)).toMatchObject({ words: 1, pasted: 10 })
  })
  it('a note known only as changed has no words, and refuses what isn’t a day', () => {
    stmt("INSERT INTO written (day, note_id, at) VALUES ('2026-12-01', 'Ideas/Boat', ?)").run(Date.now())
    expect(activityDay('2026-12-01').notes[0].words).toBeNull()
    expect(factsOf(activityDays('2026-12-01', '2026-12-01')[0], 'all')).toBe('1 note')
    expect(() => activityDay('x')).toThrow()
  })
})

describe('the grid', () => {
  it('is 53 weeks, Monday first, up to today', () => {
    const w = weeksTo('2026-12-30')
    expect(w).toHaveLength(53)
    expect(w[52]).toEqual(['2026-12-28', '2026-12-29', '2026-12-30'])
    expect(w.slice(0, 52).every((x) => x.length === 7)).toBe(true)
  })
  it('shades by words', () => {
    const d = { day: today, notes: 1, noteWords: 90, messages: 1, messageWords: 20, todos: 0 }
    expect([shadeOf(undefined, 'all'), shadeOf(d, 'notes'), shadeOf(d, 'all'), shadeOf({ ...d, noteWords: 5000 }, 'all')]).toEqual([0, 1, 2, 4])
  })
})
