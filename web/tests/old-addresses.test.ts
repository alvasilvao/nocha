// Addresses from before: a note's, by a name it had, and a message's as it was written (/m/<id>).
import { expect, it } from 'vitest'
import { renderMarkdown } from '#/server/markdown.server'
import { noteView } from '#/server/note-view.server'
import { createNote, renameFolder, renameNote } from '#/server/notes.server'
import { messagesWithOpenTodos } from '#/server/todos.server'
import { vault } from './helpers'

const at = async (slug: string) => (await noteView(slug))?.id

it('a renamed note is found by its old address, also renamed twice or with its folder', async () => {
  vault({ 'Work/Big Plan': 'x' })
  renameNote('Work/Big Plan', 'Work/Goals')
  expect(await at('work/big-plan')).toBe('Work/Goals')
  renameNote('Work/Goals', 'Work/Aims')
  renameFolder('Work', 'Job')
  for (const slug of ['work/big-plan', 'work/goals', 'work/aims']) expect(await at(slug)).toBe('Job/Aims')
  expect(await at('work/other')).toBeUndefined()
})

it('a new note at the old address is the one there', async () => {
  vault({ 'Ideas/Old name': 'x' })
  renameNote('Ideas/Old name', 'Ideas/New name')
  createNote('Ideas/Old name', 'y')
  expect(await at('ideas/old-name')).toBe('Ideas/Old name')
})

it('/m/<id> in a note still counts as a link to the message', () => {
  vault({ 'Daily/2026-12-15': '- [ ] call ([#football](/m/912))\n- [ ] read ([#football](/messages/913))' })
  expect([...messagesWithOpenTodos()].sort()).toEqual([912, 913])
  expect(renderMarkdown('[Football](/m/48?b=%5Ek3f9a)')).toContain('class="nocha-link"')
})
