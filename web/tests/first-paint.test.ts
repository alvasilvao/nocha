// @vitest-environment happy-dom
// What the page the server sends has at once, that only the device or a scroll can say: the day in the header, and
// Finish setting up as it last looked here.
import { expect, it, vi } from 'vitest'
import { DAY_START_PX, dayRead } from '#/lib/day-read'
import { deviceSetup, keepDeviceSetup } from '#/lib/device-setup'

function page(tops: Record<string, number>) {
  document.body.innerHTML = `<div><header></header>${Object.keys(tops).map((d) => `<section data-day="${d}"></section>`).join('')}</div>`
  const at = (el: Element, top: number, bottom = top) => vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({ top, bottom } as DOMRect)
  at(document.querySelector('header')!, 0, 50)
  for (const el of document.querySelectorAll<HTMLElement>('[data-day]')) at(el, tops[el.dataset.day!])
  return document.querySelector('header')!
}

it('the header has the day whose start is under it, and none where a day starts', () => {
  expect(dayRead(page({ Monday: -900, Yesterday: -100, Today: 400 }), DAY_START_PX)).toBe('Yesterday')
  expect(dayRead(page({ Monday: -900, Yesterday: 50, Today: 400 }), DAY_START_PX)).toBe('')
  expect(dayRead(page({ Monday: 60 }), DAY_START_PX)).toBe('')
})

it('the same, as the text the page’s first script has', () => {
  const header = page({ Monday: -900, Yesterday: -100, Today: 400 })
  expect(new Function('header', `return (${dayRead})(header, ${DAY_START_PX})`)(header)).toBe('Yesterday')
})

it('the setup list’s look comes back from the device’s cookie, and nothing else does', () => {
  keepDeviceSetup(['folded', 'push'])
  expect(deviceSetup(document.cookie)).toEqual(['folded', 'push'])
  keepDeviceSetup([])
  expect(deviceSetup(`a=b; ${document.cookie}`)).toEqual([])
  expect(deviceSetup('nocha-setup-look=push.<b>.x')).toEqual(['push'])
  expect(deviceSetup('other=1')).toBeNull()
  expect(deviceSetup(null)).toBeNull()
})
