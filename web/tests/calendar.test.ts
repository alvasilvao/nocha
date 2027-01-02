import { describe, expect, it } from 'vitest'
import { calendarItems, noteSummary, sourceOf, withoutIcon } from '#/server/calendar.server'
import { postTitle } from '#/server/post-title.server'
import { parseTodo } from '#/lib/todo-fields'
import { vault } from './helpers'

describe('calendar text', () => {
  it('reads a to-do due date (Obsidian Tasks 📅) and drops it from the text', () => {
    expect(parseTodo('call the dentist 📅 2026-12-20')).toMatchObject({ day: '2026-12-20', text: 'call the dentist' })
    expect(parseTodo('pay rent 📅2027-01-01 #home')).toMatchObject({ day: '2027-01-01', text: 'pay rent #home' })
    expect(parseTodo('no date here').day).toBeNull()
  })

  it("takes a post's title from its first heading, without markdown", () => {
    expect(postTitle('# 🦀 Ownership: **one** owner\n\nbody')).toBe('🦀 Ownership: one owner')
    expect(postTitle('\n[A link](https://x.y) said hi\nmore')).toBe('A link said hi')
  })

  it('shows [[links]] in titles as their names, not their paths', async () => {
    expect(postTitle('# Met [[People/Olivia]] and [[Work/Plan|the plan]]')).toBe('Met Olivia and the plan')
    vault({ 'Daily/2026-12-20': '- [ ] Weight of [[People/Olivia|Olivia]] 📅 2026-12-20 19:30-19:50 ^k3f9a\n- [ ] Call [[People/Ana López]] 📅 2026-12-20' })
    const titles = (await calendarItems('2026-12-20', '2026-12-20')).filter((x) => x.kind === 'todo').map((x) => x.title)
    expect(titles).toEqual(expect.arrayContaining(['Weight of Olivia', 'Call Ana López']))
  })

  it('drops a leading emoji only when it is the icon shown beside it', () => {
    expect(withoutIcon('📰 Stockholm — Tuesday', '📰')).toBe('Stockholm — Tuesday')
    expect(withoutIcon('📰 Stockholm', '⚽')).toBe('📰 Stockholm')
    expect(withoutIcon('Rust', undefined)).toBe('Rust')
  })

  it("finds the daily review's summary line", () => {
    expect(noteSummary('---\na: 1\n---\n> 🗒 Gym, then the bank\n\n- walked')).toBe('Gym, then the bank')
    expect(noteSummary('just notes')).toBeNull()
  })
})

describe('moving a to-do', () => {
  it('writes the date and time after the words, other details kept', async () => {
    const { retime } = await import('#/server/calendar.server')
    expect(retime('14:00-15:30 call the plumber 📅 2026-12-18', '2026-12-19', 600, 690)).toBe('10:00-11:30 call the plumber 📅 2026-12-19')
    expect(retime('run 📅 2026-12-18 07:30 #health 🔔 30m', '2026-12-18', 480, null)).toBe('08:00 run #health 🔔 30m 📅 2026-12-18')
    expect(retime('pay rent 📅 2026-12-20', '2026-12-21', 540, 560)).toBe('09:00-09:20 pay rent 📅 2026-12-21')
    expect(retime('no date yet', '2026-12-22', 60, 120)).toBe('01:00-02:00 no date yet 📅 2026-12-22')
    expect(retime('back to all day 📅 2026-12-18 14:00-15:00 🔔 5m', '2026-12-18', null, null)).toBe('back to all day 📅 2026-12-18')
  })
})

describe('sourceOf', () => {
  it('names a daily note by its day', () => {
    expect(sourceOf(`Daily/${new Date().getFullYear()}-12-15`)).toMatch(/^\w{3} 15 Dec note$/)
  })
  it('names any other note by its name', () => {
    expect(sourceOf('Projects/Nocha ideas')).toBe('Nocha ideas')
  })
})
