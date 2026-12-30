// @vitest-environment happy-dom
// To-do's box for a new one (components/TodoAdd.tsx) and the line it writes (newTodoText).
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { enqueue } from './ui'
import { newTodoText, parseTodo } from '#/lib/todo-fields'
import { ymd } from '#/lib/dates'

const { TodoAdd } = await import('#/components/TodoAdd')

const NONE = { day: null, start: null, repeat: null }
const TODAY = '2026-12-30'
const text = (typed: string, picks = {}) => newTodoText(typed, { ...NONE, ...picks }, TODAY, 30)

describe('the line of a new to-do', () => {
  it('is its words alone for today', () => {
    expect(text(' call  the bank ')).toBe('call the bank')
    expect(text('call the bank', { day: TODAY })).toBe('call the bank')
  })
  it('has the day, time and repeat picked', () => {
    expect(text('call', { day: '2027-01-02' })).toBe('call 📅 2027-01-02')
    expect(text('call', { start: 14 * 60 })).toBe('14:00-14:30 call 📅 2026-12-30')
    expect(text('call', { start: 23 * 60 + 45 })).toBe('23:45-24:00 call 📅 2026-12-30')
    expect(text('call', { repeat: 'every week' })).toBe('call 🔁 every week 📅 2026-12-30')
  })
  it('takes a time typed first, and what is picked over it', () => {
    expect(text('9:30 call')).toBe('09:30 call 📅 2026-12-30')
    expect(text('14:00-15:00 call', { day: '2027-01-02' })).toBe('14:00-15:00 call 📅 2027-01-02')
    expect(text('9:30 call', { start: 600 })).toBe('10:00-10:30 call 📅 2026-12-30')
    expect(text('buy 3 eggs')).toBe('buy 3 eggs')
  })
  it('keeps the details typed in full', () => {
    expect(text('call 📅 2027-01-05')).toBe('call 📅 2027-01-05')
  })
})

describe('the box', () => {
  const box = () => screen.getByLabelText<HTMLInputElement>('New to-do')
  const type = (v: string) => fireEvent.change(box(), { target: { value: v } })
  const enter = () => fireEvent.submit(box().form!)
  const sent = () => enqueue.mock.lastCall![0].text as string

  it('shows the choices while in it, and closes when empty', () => {
    render(<TodoAdd />)
    expect(screen.queryByText('Tomorrow')).toBeNull()
    fireEvent.focus(box())
    expect(screen.getByText('Today').getAttribute('aria-pressed')).toBe('true')
    fireEvent.pointerDown(document.body)
    expect(screen.queryByText('Tomorrow')).toBeNull()
  })
  it.each(['Cancel', 'Escape'])('%s drops the words and what was picked', (how) => {
    render(<TodoAdd />)
    fireEvent.focus(box())
    type('regretted')
    fireEvent.click(screen.getByText('Tomorrow'))
    if (how === 'Escape') fireEvent.keyDown(box(), { key: 'Escape' })
    else fireEvent.click(screen.getByLabelText('Cancel'))
    expect(box().value).toBe('')
    expect(screen.queryByText('Tomorrow')).toBeNull()
    expect(enqueue).not.toHaveBeenCalled()
    fireEvent.focus(box())
    expect(screen.getByText('Today').getAttribute('aria-pressed')).toBe('true')
  })
  it('adds with Enter, and keeps the day for the next one', () => {
    render(<TodoAdd />)
    fireEvent.focus(box())
    type('one')
    enter()
    expect(sent()).toBe('one')
    fireEvent.click(screen.getByText('Tomorrow'))
    const d = new Date()
    const tomorrow = ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1))
    for (const words of ['two', 'three']) {
      type(words)
      enter()
      expect(parseTodo(sent())).toMatchObject({ text: words, day: tomorrow })
    }
    expect(box().value).toBe('')
  })
})
