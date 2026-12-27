// Ask Nocha and New job (the Agents page): what Nocha's box starts with (components/AskBox.tsx).
// @vitest-environment happy-dom
import { beforeEach, expect, it } from 'vitest'
import { startAsking } from '#/components/AskBox'

const KEY = 'nocha:ask-claude-draft'
beforeEach(() => localStorage.clear())

it('New job on an agent starts the message with its name; another agent, or Ask Nocha, takes its place', () => {
  startAsking('Tutor')
  expect(localStorage.getItem(KEY)).toBe('A new job for Tutor: ')
  startAsking('Sports')
  expect(localStorage.getItem(KEY)).toBe('A new job for Sports: ')
  startAsking()
  expect(localStorage.getItem(KEY)).toBeNull()
})

it('what I typed and didn’t send stays', () => {
  localStorage.setItem(KEY, 'A new job for Tutor: verbs')
  startAsking('Sports')
  startAsking()
  expect(localStorage.getItem(KEY)).toBe('A new job for Tutor: verbs')
})
