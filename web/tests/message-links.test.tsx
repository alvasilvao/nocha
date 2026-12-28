// @vitest-environment happy-dom
// A link to a message (a quote's link back) opens its thread beside the page (hooks/use-open-note.ts openNochaLink).
import { router, server } from './ui'
import { beforeEach, expect, it, vi } from 'vitest'
import { openNochaLink, openTodo } from '#/hooks/use-open-note'
import { messageAt } from '#/lib/post-line'
import { sideTag } from '#/lib/tags'
import { sideTodo, todoSide } from '#/lib/todo-side'
import type { AnyRouter } from '@tanstack/react-router'

let wide = true
const at = router.history.location as typeof router.history.location & { href: string }
const open = (href: string, click?: Parameters<typeof openNochaLink>[2]) => openNochaLink(router as unknown as AnyRouter, href, click)
/** The address opened, its ?side as text. */
const side = () => new URL(router.history.push.mock.lastCall![0], 'http://x').searchParams.get('side')

beforeEach(() => {
  wide = true
  window.matchMedia = ((q: string) => ({ matches: q.includes('1024') && wide })) as unknown as typeof window.matchMedia
  Object.assign(at, { pathname: '/channels/journal', search: '', hash: '', href: '/channels/journal', state: {} })
  server.findMessage.mockResolvedValue({ channel: 'tutor', id: 48, thread: null })
})

it('a post opens beside the page, at the line quoted', async () => {
  await open('/messages/48?b=%5Ek3f9a')
  expect(router.history.push.mock.lastCall![0]).toMatch(/^\/channels\/journal\?/)
  expect(side()).toBe('thread:48#m48/^k3f9a')
})

it('a reply opens in its thread, and a replaced post as what it is now', async () => {
  server.findMessage.mockResolvedValue({ channel: 'tutor', id: 60, thread: 48 })
  await open('/m/52')
  expect(side()).toBe('thread:48#m60')
})

it('on a phone, with ⌘, or gone: the message’s own page', async () => {
  await open('/messages/48', { target: null, metaKey: true, ctrlKey: false })
  expect(router.history.push.mock.lastCall![0]).toBe('/messages/48')
  wide = false
  await open('/messages/49')
  expect(router.history.push.mock.lastCall![0]).toBe('/messages/49')
  expect(server.findMessage).not.toHaveBeenCalled()
  wide = true
  server.findMessage.mockResolvedValue(null)
  await open('/messages/50')
  expect(router.history.push.mock.lastCall![0]).toBe('/messages/50')
})

it('a tag opens beside the page; from the pane, on what was there', async () => {
  await open('/tags/sport/cycling')
  expect(router.history.push.mock.lastCall![0]).toMatch(/^\/channels\/journal\?/)
  expect(side()).toBe('tag:sport/cycling')
  expect(sideTag(side()!)).toBe('sport/cycling')
  Object.assign(at, { search: '?side=tag:sport', state: { overlay: 1 } })
  const pane = document.createElement('aside')
  pane.setAttribute('data-side-pane', '')
  await open('/tags/art', { target: pane, metaKey: false, ctrlKey: false })
  expect(side()).toBe('tag:art')
  expect(router.history.push.mock.lastCall![1]).toMatchObject({ overlay: 2 })
})

it('a tag on a phone or with ⌘ is its page, and on its own page nothing', async () => {
  await open('/tags/art', { target: null, metaKey: true, ctrlKey: false })
  expect(router.history.push.mock.lastCall![0]).toBe('/tags/art')
  Object.assign(at, { pathname: '/tags/Sport' })
  router.history.push.mockClear()
  await open('/tags/sport')
  expect(router.history.push).not.toHaveBeenCalled()
  wide = false
  await open('/tags/music')
  expect(router.history.push.mock.lastCall![0]).toBe('/tags/music')
})

it('a to-do opens beside the page; on a phone, on Calendar', () => {
  const todo = (click?: Parameters<typeof openTodo>[3]) => openTodo(router as unknown as AnyRouter, todoSide('Daily/A', 2), '/calendar/day/2026-12-20', click)
  todo()
  expect(sideTodo(side()!)).toEqual({ noteId: 'Daily/A', line: 2 })
  wide = false
  todo()
  expect(router.history.push.mock.lastCall![0]).toBe('/calendar/day/2026-12-20')
})

it('any other page of Nocha opens in place', async () => {
  await open('/settings/updates')
  expect(router.history.push.mock.lastCall![0]).toBe('/settings/updates')
})

it('nothing opens over a page gone to meanwhile', async () => {
  server.findMessage.mockImplementation(vi.fn(async () => {
    at.href = '/todo'
    return { channel: 'tutor', id: 48, thread: null }
  }))
  await open('/messages/48')
  expect(router.history.push).not.toHaveBeenCalled()
})

it('reads the message and line out of an address', () => {
  expect([messageAt('m48'), messageAt('m48/^k3f9a'), messageAt('Heading'), messageAt(undefined)]).toEqual([{ id: 48, line: undefined }, { id: 48, line: '^k3f9a' }, null, null])
})
