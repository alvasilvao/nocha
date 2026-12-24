// What a box keeps of what's typed while it sends (lib/after-send.ts).
import { expect, it } from 'vitest'
import { afterSend, unsent } from '#/lib/after-send'

it('takes out only what was sent', () => {
  expect(afterSend('Hello', 'Hello')).toBe('')
  expect(afterSend(' Hello \n', 'Hello')).toBe('')
  expect(afterSend('Hello\n\nand one more', 'Hello')).toBe('and one more')
  expect(afterSend('> a quote\nHello', 'Hello')).toBe('> a quote')
  expect(afterSend('Hello Hello', 'Hello')).toBe('Hello')
})

it('keeps everything when the words sent were changed, or replaced', () => {
  expect(afterSend('Hallo you', 'Hello you')).toBe('Hallo you')
  expect(afterSend('Something else', 'Hello')).toBe('Something else')
  expect(afterSend('', 'Hello')).toBe('')
})

it('puts back what failed to go before what was written since', () => {
  expect(unsent('', 'Hello')).toBe('Hello')
  expect(unsent('and this', 'Hello')).toBe('Hello\nand this')
})
