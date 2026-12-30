// @vitest-environment happy-dom
// What's done to a to-do or a reminder says the same, with the same Undo, wherever it's done (components/todo-changes.ts,
// reminder-changes.ts).
import { pressToast, router, server, toast } from './ui'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import fs from 'node:fs'
import path from 'node:path'
import { expect, it, vi } from 'vitest'
import type { CalItem } from '#/functions/calendar'
import { parseTodo } from '#/lib/todo-fields'

const { TodoTick } = await import('#/components/calendar/items')
const { TodoDetail } = await import('#/components/calendar/TodoDetail')
const { changeReminder } = await import('#/components/reminder-changes')
const { deleteTodoLine, putOnTodo, tickTodo } = await import('#/components/todo-changes')

const raw = '- [ ] call Ana'
const ref = { noteId: 'A', line: 3, raw }
const todo: CalItem = { id: 't:A:3', day: '2020-01-06', kind: 'todo', time: null, title: 'call Ana', html: 'call Ana', ref, fields: parseTodo(raw.slice(6)) }

it.each([
  ['the Calendar’s circle', () => render(<TodoTick item={todo} />), () => screen.getByRole('checkbox')],
  ['a to-do opened', () => render(<TodoDetail item={todo} onGone={vi.fn()} />), () => screen.getByRole('button', { name: 'Mark as done' })],
])('ticked: %s', async (_where, draw, circle) => {
  server.setTodoDone.mockResolvedValue({ ok: true, raw: 'DONE', line: 4 })
  draw()
  fireEvent.click(circle())
  await waitFor(() => expect(toast).toHaveBeenCalledWith('Done', expect.objectContaining({ icon: '✅' })))
  pressToast()
  // Where it is now: a repeating one's next went in above it.
  await waitFor(() => expect(server.setTodoDone).toHaveBeenLastCalledWith({ data: { noteId: 'A', line: 4, raw: 'DONE', done: false } }))
  expect(toast).toHaveBeenCalledOnce()
})

it('one that couldn’t be ticked says so, with nothing to undo', async () => {
  server.setTodoDone.mockResolvedValue({ ok: false, error: 'It changed' })
  expect(await tickTodo(router as never, ref, true)).toBe(false)
  expect(toast.error).toHaveBeenCalled()
  expect(toast).not.toHaveBeenCalled()
})

it('Delete goes at once, and Undo puts the line back', async () => {
  server.deleteTodo.mockResolvedValue({ line: 5 })
  const gone = vi.fn()
  render(<TodoDetail item={todo} onGone={gone} />)
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
  await waitFor(() => expect(toast).toHaveBeenCalledWith('Deleted from its note', expect.anything()))
  expect(gone).toHaveBeenCalledOnce()
  pressToast()
  expect(server.undoDeleteTodo).toHaveBeenCalledWith({ data: { noteId: 'A', line: 5, raw } })
  server.deleteTodo.mockRejectedValue(new Error('no'))
  expect(await deleteTodoLine(router as never, ref)).toBe(false)
})

it('a message taken off To-do can be put back', async () => {
  server.setMessageTodo.mockResolvedValueOnce({ on: false }).mockResolvedValueOnce({ on: true })
  const onChange = vi.fn()
  expect(await putOnTodo(router as never, 7, { onChange })).toBe(false)
  expect(toast).toHaveBeenCalledWith('Removed from To-do', expect.anything())
  pressToast()
  await waitFor(() => expect(onChange).toHaveBeenLastCalledWith(true))
  expect(server.setMessageTodo).toHaveBeenLastCalledWith({ data: { messageId: 7, item: null, on: true } })
})

it('a reminder’s Undo puts back the one before, unless it already came due', async () => {
  const soon = Date.now() + 3_600_000
  const set = vi.fn(async () => ({ was: soon as number | null }))
  const action = () => toast.mock.lastCall![1].action
  await changeReminder(set, null, () => {})
  expect(toast).toHaveBeenLastCalledWith('Reminder cancelled', expect.anything())
  action().onClick()
  expect(set).toHaveBeenLastCalledWith(soon)

  set.mockResolvedValue({ was: null })
  await changeReminder(set, soon, () => {})
  expect(toast.mock.lastCall![0]).toMatch(/^Reminder set for /)
  action().onClick()
  expect(set).toHaveBeenLastCalledWith(null)

  set.mockResolvedValue({ was: Date.now() - 1000 })
  await changeReminder(set, null, () => {})
  expect(action()).toBeUndefined()
})

it('nothing else changes a to-do’s tick or deletes one: the words and the Undo are in one place', () => {
  const src = path.resolve(import.meta.dirname, '../src')
  const uses = (name: string) =>
    ['components', 'routes', 'hooks', 'lib']
      .flatMap((d) => fs.readdirSync(path.join(src, d), { recursive: true, encoding: 'utf8' }).map((f) => path.join(d, f)))
      .filter((f) => /\.tsx?$/.test(f) && new RegExp(`\\b${name}\\(\\{`).test(fs.readFileSync(path.join(src, f), 'utf8')))
      .sort()
  // The outbox sends the To-do page's ticks, made offline too; that page says so with tickedToast.
  expect(uses('setTodoDone')).toEqual(['components/todo-changes.ts', 'lib/outbox.ts'])
  for (const f of ['deleteTodo', 'undoDeleteTodo', 'setMessageTodo']) expect(uses(f)).toEqual(['components/todo-changes.ts'])
})

it('In progress and Cancelled are buttons in its editor, saved with the rest', async () => {
  const { TodoEditor } = await import('#/components/TodoEditor')
  const onSave = vi.fn(async () => true)
  render(<TodoEditor fields={parseTodo('call Ana')} done={false} status="open" onSave={onSave} onToggleDone={vi.fn()} onDelete={vi.fn()} />)
  fireEvent.click(screen.getByRole('radio', { name: 'In progress' }))
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ text: 'call Ana' }), 'doing'))
})

it('one without a day of its own can have a time: it gets its daily note’s day with it, and loses both together', async () => {
  const { TodoEditor } = await import('#/components/TodoEditor')
  const onSave = vi.fn(async () => true)
  render(<TodoEditor fields={parseTodo('Check in')} done={false} status="open" noteDay="2026-12-30" onSave={onSave} onToggleDone={vi.fn()} onDelete={vi.fn()} />)
  const pick = async () => {
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Starts' }), { key: 'Enter' })
    fireEvent.keyDown(await screen.findByRole('option', { name: '14:00' }), { key: 'Enter' })
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Starts' }).textContent).toBe('14:00'))
  }
  await pick()
  fireEvent.click(screen.getByRole('button', { name: 'Its note’s day' }))
  expect(screen.getByRole('combobox', { name: 'Starts' }).textContent).toBe('All day')
  await pick()
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ day: '2026-12-30', start: 14 * 60, end: 14 * 60 + 20 }), undefined))
})

it('one whose time moves keeps having no end', async () => {
  const { TodoEditor } = await import('#/components/TodoEditor')
  const onSave = vi.fn(async () => true)
  render(<TodoEditor fields={parseTodo('09:00 Check in 📅 2026-12-30')} done={false} status="open" onSave={onSave} onToggleDone={vi.fn()} onDelete={vi.fn()} />)
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Starts' }), { key: 'Enter' })
  fireEvent.keyDown(await screen.findByRole('option', { name: '14:00' }), { key: 'Enter' })
  fireEvent.click(await screen.findByRole('button', { name: 'Save' }))
  await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ start: 14 * 60, end: null }), undefined))
})
