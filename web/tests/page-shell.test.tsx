// @vitest-environment happy-dom
// A page that takes a moment to load opens as its shell, over the page being left (lib/page-shell.ts).
import fs from 'node:fs'
import path from 'node:path'
import { Outlet, RouterProvider, createBrowserHistory, createRootRoute, createRoute, createRouter, redirect } from '@tanstack/react-router'
import { act, cleanup, render, screen } from '@testing-library/react'
import * as lucide from 'lucide-react'
import type { ReactElement } from 'react'
import { afterEach, expect, it } from 'vitest'
import { ChannelIcon } from '#/components/ChannelIcon'
import { DraftsMark } from '#/components/DraftsMark'
import { NoteMark } from '#/components/NoteMark'
import { PAGES } from '#/components/PageShell'
import { AgentsMark, StarredMark } from '#/components/place-marks'
import { ReminderMark } from '#/components/ReminderMark'
import { ThreadsDmsMark } from '#/components/ThreadsDmsMark'
import { TodoMark } from '#/components/TodoMark'
import { SHELL_MS, startPageShell, usePageShell } from '#/lib/page-shell'

const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)))
const SLOW = 300

async function app() {
  window.history.replaceState(null, '', '/later')
  const root = createRootRoute({
    component: function Layout() {
      const { shell, landed } = usePageShell()
      return (
        <div data-testid="pane" data-landed={landed || undefined}>
          {shell && <p>shell of {shell.pathname}</p>}
          <Outlet />
        </div>
      )
    },
  })
  const page = (at: string, ms: number) =>
    createRoute({ getParentRoute: () => root, path: at, gcTime: 0, loader: () => new Promise((r) => setTimeout(r, ms)), component: () => <p>page {at}</p> })
  const router = createRouter({
    routeTree: root.addChildren([
      page('/later', 0),
      page('/todo', 0),
      page('/recent', SLOW),
      page('/trash', SLOW),
      createRoute({
        getParentRoute: () => root,
        path: '/old',
        beforeLoad: () => {
          throw redirect({ to: '/recent' as never })
        },
      }),
      createRoute({
        getParentRoute: () => root,
        path: '/broken',
        loader: () => new Promise((_, no) => setTimeout(() => no(new Error('no')), SLOW)),
        errorComponent: () => <p>broken</p>,
      }),
    ]),
    history: createBrowserHistory(),
  })
  startPageShell(router)
  render(<RouterProvider router={router as never} />)
  await wait(50)
  return { router, go: (href: string) => act(() => router.history.push(href)) }
}
const shell = () => screen.queryByText(/^shell of/)?.textContent ?? null

afterEach(cleanup)

it('a quick page opens without a shell', async () => {
  const { go } = await app()
  go('/todo')
  for (let i = 0; i < 6; i++) {
    expect(shell()).toBeNull()
    await wait(SHELL_MS / 3)
  }
  expect(screen.getByText('page /todo')).toBeTruthy()
})

it('a slow one opens as its shell, the page left under it, and then takes its place', async () => {
  const { go } = await app()
  go('/recent')
  await wait(SHELL_MS / 2)
  expect(shell()).toBeNull()
  await wait(SHELL_MS)
  expect(shell()).toBe('shell of /recent')
  expect(screen.getByText('page /later')).toBeTruthy()
  await wait(SLOW)
  expect(shell()).toBeNull()
  expect(screen.getByText('page /recent')).toBeTruthy()
  expect(screen.getByTestId('pane').dataset.landed).toBe('true')
  await wait(500)
  expect(screen.getByTestId('pane').dataset.landed).toBeUndefined()
})

it('Back while it loads shows the page left again', async () => {
  const { go, router } = await app()
  go('/recent')
  await wait(SHELL_MS * 1.5)
  act(() => router.history.back())
  await wait(50)
  expect(shell()).toBeNull()
  expect(screen.getByText('page /later')).toBeTruthy()
  await wait(SLOW)
  expect(screen.getByText('page /later')).toBeTruthy()
})

it('follows to another page tapped meanwhile, and a redirect', async () => {
  const { go } = await app()
  go('/recent')
  await wait(SHELL_MS * 1.5)
  go('/trash')
  await wait(20)
  expect(shell()).toBe('shell of /trash')
  await wait(SLOW + 50)
  expect(screen.getByText('page /trash')).toBeTruthy()
  await wait(500)
  go('/old')
  await wait(SHELL_MS * 1.5)
  expect(shell()).toBe('shell of /recent')
})

it('gives way to an error', async () => {
  const { go } = await app()
  go('/broken')
  await wait(SHELL_MS * 1.5)
  expect(shell()).toBe('shell of /broken')
  await wait(SLOW)
  expect(shell()).toBeNull()
  expect(screen.getByText('broken')).toBeTruthy()
})

it('the page loading again (a live update) shows none', async () => {
  const { go, router } = await app()
  go('/recent')
  await wait(SHELL_MS + SLOW + 600)
  act(() => void router.invalidate())
  await wait(SHELL_MS * 1.5)
  expect(shell()).toBeNull()
})

it('names each page as its own header does', () => {
  const dir = path.resolve(import.meta.dirname, '../src/routes')
  // By what's drawn: an icon can have two names (Trash2 is Trash).
  const drawn = (icon: unknown) => (icon as { displayName: string } | undefined)?.displayName ?? 'no icon'
  const icons = { ...lucide, AgentsMark, ChannelIcon, DraftsMark, NoteMark, ReminderMark, StarredMark, ThreadsDmsMark, TodoMark }
  const own = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.tsx'))
    .flatMap((f) => {
      const text = fs.readFileSync(path.join(dir, f), 'utf8')
      const m = /<(?:PaneHeader|NotesHeader) title="([^"]+)"(?: icon=\{<(\w+) \/>\})?/.exec(text)
      const at = /createFileRoute\('([^']+)'\)/.exec(text)?.[1]
      // Tag's is for a tag that isn't there; Search and the like load nothing.
      if (!m || !at || at === '/tags/$' || !/^ {2}loader:/m.test(text)) return []
      return [`${at.replace(/_/g, '').replace(/\/\{-\$\w+\}$/, '')}: ${drawn(icons[m[2] as keyof typeof icons])} ${m[1]}`]
    })
  expect(Object.entries(PAGES).map(([at, p]) => `${at}: ${drawn((p.icon as ReactElement | undefined)?.type)} ${p.title}`).sort()).toEqual(own.sort())
})
