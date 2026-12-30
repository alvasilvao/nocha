// A to-do in progress (`- [/]`) or cancelled (`- [-]`), as Obsidian Tasks writes them.
import { expect, it, vi } from 'vitest'
import { nextCheckItem, setBlock } from '#/lib/editor-blocks'
import { doneTarget } from '#/lib/task-lines'
import { tidyTodos } from '#/lib/tidy-todos'
import { formatTodo, lineStatus, parseTodo, withStatus } from '#/lib/todo-fields'
import { renderMarkdown } from '#/server/markdown.server'
import { allTodos, rewriteTodo, setTodoDone } from '#/server/todos.server'
import { read, vault } from './helpers'

vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 30, 12) })
const same = (t: string) => t

it('one in progress is open, a cancelled one isn’t; any other mark is text', () => {
  vault({ A: '- [ ] a\n- [/] b 📅 2026-12-31\n- [-] c\n- [x] d\n- [?] e\n- [/]no\n' })
  expect(allTodos().map((t) => [t.text, t.done])).toEqual([['a', false], ['b 📅 2026-12-31', false], ['c', true], ['d', true]])
  expect(['- [ ] a', '- [/] a', '- [-] a', '- [X] a', 'a'].map(lineStatus)).toEqual(['open', 'doing', 'cancelled', 'done', 'open'])
})

it('changes its box and the date that goes with it', () => {
  vault({ A: '- [ ] a 🔁 every week 📅 2026-12-30 ^ab1\n' })
  const to = (status: 'open' | 'doing' | 'cancelled') => rewriteTodo('A', 0, read('A')!.split('\n')[0], same, status).raw
  expect(to('doing')).toBe('- [/] a 🔁 every week 📅 2026-12-30 ^ab1')
  // Cancelled, it doesn't come round again.
  expect(to('cancelled')).toBe('- [-] a 🔁 every week 📅 2026-12-30 ❌ 2026-12-30 ^ab1')
  expect(read('A')!.trim().split('\n')).toHaveLength(1)
  expect(to('open')).toBe('- [ ] a 🔁 every week 📅 2026-12-30 ^ab1')
})

it('its circle: one in progress is done, and repeats; a cancelled one opens again', () => {
  vault({ A: '- [/] a 🔁 every week 📅 2026-12-30\n- [-] b ❌ 2026-12-29\n' })
  setTodoDone('A', 0, '- [/] a 🔁 every week 📅 2026-12-30', true)
  setTodoDone('A', 2, '- [-] b ❌ 2026-12-29', false)
  expect(read('A')).toBe('- [ ] a 🔁 every week 📅 2027-01-06\n- [x] a 🔁 every week 📅 2026-12-30 ✅ 2026-12-30\n- [ ] b\n')
})

it('an edit keeps how it is, and when it was cancelled', () => {
  vault({ A: '- [-] b ❌ 2026-12-29\n' })
  expect(rewriteTodo('A', 0, '- [-] b ❌ 2026-12-29', (t) => formatTodo({ ...parseTodo(t), text: 'c' })).raw).toBe('- [-] c ❌ 2026-12-29')
  expect(withStatus('a ❌ 2026-12-29', 'cancelled', 'done', '2026-12-30')).toBe('a ✅ 2026-12-30')
})

it('at the bottom of its note: in progress with the open ones, cancelled with the done', () => {
  expect(tidyTodos('- [-] c\n- [/] b\ntext\n- [ ] a\n')).toBe('text\n\n## To do\n- [/] b\n- [ ] a\n\n## Done\n- [-] c\n')
  expect(doneTarget(['- [x] a', '- [/] b', '- [-] c'], 0)).toBe(2)
  expect(doneTarget(['- [x] a', '- [-] c'], 0)).toBeNull()
})

it('in the editor: another kind of line, and Enter', () => {
  expect(setBlock('- [/] a', 'bullet')).toBe('- a')
  expect(nextCheckItem('- [/] a')).toBe('- [ ] ')
  expect(nextCheckItem('2. [-] a')).toBe('3. [ ] ')
  expect(nextCheckItem('- [/] ')).toBe('')
})

it('in a post: a box of its own, struck out only when cancelled', () => {
  const html = renderMarkdown('- [/] half\n- [-] never ❌ 2026-12-30\n- [?] what')
  expect(html).toContain('<li><input type="checkbox" class="todo-doing" disabled>half</li>')
  expect(html).toContain('class="todo-cancelled" disabled><span class="done">never <span class="todo-chip todo-chip-cancelled">✕ Today</span></span>')
  expect(html).toContain('<li>[?] what</li>')
})
