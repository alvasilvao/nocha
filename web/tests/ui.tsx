// For tests that render a component (`// @vitest-environment happy-dom` on their first line): import this
// first, before the component. Every server function is a spy, by its name in `server`, so a test says
// what Nocha answers and sees what it was asked; the router, the outbox and toasts are spies too. The
// post's editor, which needs a real browser, is a stand-in.
import fs from 'node:fs'
import path from 'node:path'
import { cleanup, fireEvent } from '@testing-library/react'
import { afterEach, beforeEach, vi } from 'vitest'
import type { Mock } from 'vitest'
import type { Message } from '#/functions/messages'

const FUNCTIONS = path.resolve(import.meta.dirname, '../src/functions')

/** The server functions, by name. Each answers nothing until a test says what. */
export const server: Record<string, Mock> = {}

for (const file of fs.readdirSync(FUNCTIONS)) {
  const text = fs.readFileSync(path.join(FUNCTIONS, file), 'utf8')
  const names = [...text.matchAll(/^export const (\w+) = createServerFn\(/gm)].map((m) => m[1])
  for (const n of names) server[n] = vi.fn()
  vi.doMock(`#/functions/${file.replace(/\.ts$/, '')}`, () => Object.fromEntries(names.map((n) => [n, server[n]])))
}

export const router = {
  invalidate: vi.fn(async () => {}),
  navigate: vi.fn(async () => {}),
  preloadRoute: vi.fn(async () => {}),
  buildLocation: ({ params }: { params: { channel: string; thread: string } }) => ({ href: `/channels/${params.channel}/${params.thread}` }),
  state: { matches: [{ pathname: '/' }], location: { pathname: '/' } },
  subscribe: vi.fn(() => () => {}),
  history: { location: { pathname: '/', search: '', hash: '', state: {} }, push: vi.fn(), replace: vi.fn(), go: vi.fn(), back: vi.fn() },
}
const noNotes = () => ({ notesTree: { folders: [] as string[], notes: [] as { id: string; title: string; folder: string }[], channels: [], posts: {}, tags: [], version: 1 }, stars: [], sections: [], noteReminders: {} })
/** What the root layout loaded (its channels, for who a DM is with). */
export const root = { jobDms: {} as Record<string, string>, channels: [] as { id: string; dm: { label: string; icon: string } | null }[], runner: true, voice: true, taskWords: ['task'], ...noNotes() }
const loaded = (o?: { select?: (d: unknown) => unknown }) => (o?.select ? o.select(root) : root)
vi.doMock('@tanstack/react-router', () => ({
  Link: ({ to, params, search, hash, ...props }: React.ComponentProps<'a'> & {
    to: string; params: Record<string, string>; search?: { at: number }; hash?: string
  }) => {
    const path = to.replace('/{-$thread}', '').replace(/\$(\w+)/g, (_, key) => params[key])
    return <a {...props} href={path + (search?.at ? '?at=' + search.at : '') + (hash ? '#' + hash : '')} />
  },
  useRouter: () => router,
  useNavigate: () => router.navigate,
  useLoaderData: loaded,
  useMatch: () => undefined,
  useCanGoBack: () => false,
  useHydrated: () => true,
  getRouteApi: () => ({ useLoaderData: loaded }),
}))

export const enqueue = vi.fn()
vi.doMock('#/lib/outbox', () => ({ enqueue, useOutboxEvents: () => {} }))

export const toast = Object.assign(vi.fn(), { error: vi.fn(), dismiss: vi.fn() })
vi.doMock('sonner', () => ({ toast }))
/** Presses the button of the last toast (Undo). */
export const pressToast = () => toast.mock.lastCall![1].action.onClick()

vi.doMock('#/components/PostEditor', () => ({
  POST_EDITOR_OPEN: 'nocha:post-editor',
  PostEditor: (p: { noteId: string; body: string; active: boolean }) => <textarea aria-label={`Editor of ${p.noteId}`} data-active={p.active} defaultValue={p.body} />,
}))

vi.doMock('#/components/DayText', () => ({ DayText: (p: { noteId: string; body: string }) => <p aria-label={`Day ${p.noteId}`}>{p.body}</p> }))

beforeEach(() => {
  for (const f of [...Object.values(server), router.invalidate, router.navigate, router.history.push, router.history.back, toast, toast.error]) f.mockReset()
  for (const f of Object.values(server)) f.mockResolvedValue(undefined)
  router.invalidate.mockResolvedValue(undefined)
  router.navigate.mockResolvedValue(undefined)
  enqueue.mockReset().mockResolvedValue('sent')
  Object.assign(root, { jobDms: {}, channels: [], runner: true, voice: true, taskWords: ['task'], ...noNotes() })
  localStorage.clear()
  sessionStorage.clear()
  window.location.hash = ''
  Element.prototype.scrollIntoView = vi.fn()
})
afterEach(cleanup)

/** A job's post, with what a test needs changed. */
export const message = (over: Partial<Message> = {}): Message => ({
  id: 7,
  look: 'chat',
  author: 'italian',
  authorName: 'Italian',
  authorIcon: '🇮🇹',
  html: '<p>Buongiorno</p>',
  createdAt: new Date(2026, 0, 5, 7, 30).getTime(),
  time: '07:30',
  day: 'Monday 5 January',
  todo: false,
  noteId: null,
  noteBody: null,
  noteHash: null,
  noteAt: 0,
  isReply: false,
  reactions: [],
  reminder: null,
  previews: [],
  ...over,
})

/** A finger held on `el`: the menu opens after a moment (await it with findBy…). */
export const longPress = (el: Element) => fireEvent.pointerDown(el, { pointerType: 'touch', isPrimary: true, button: 0, clientX: 5, clientY: 5 })
