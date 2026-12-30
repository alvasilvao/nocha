// Opening a note from a [[link]]: one rule for every link (rendered in posts, threads and to-dos by
// server/markdown.server.ts as <a class="wikilink">, or clicked in a note's editor).
// - On a computer (wide, from `lg`), the note opens in the side pane beside the page (?side=<slug>,
//   components/NoteSidePane.tsx), so you don't lose your place. It's the thread pane's slot: the
//   pane replaces an open thread, and opening a thread closes the pane.
//   A note in a list (All notes, Recent, Starred, a tag) opens the same way (components/NoteListLink.tsx).
// - On a phone, or Cmd/Ctrl-click in a note, the note's page. (Cmd/Ctrl/Shift-click on a rendered
//   link is the browser's: a new tab or window, as for any link.)
// - A link clicked inside the pane opens in the pane; ‹ there steps back.
// - A link to a note that isn't there yet makes it first, as in Obsidian.
// - A link to a line ([[Note#^k3f9a]], [[Note#Heading]]: a quote's) opens the note at that line
//   (#<line> on the note's page, ?side=<slug>#<line> in the pane), shown briefly highlighted.
// - A file (a picture, a PDF) opens in the pane too, on a computer, if the browser can show it
//   (?side=file:<path>, lib/note-files.ts); on a phone, or if not, it's the plain link.
// - A link to a message (/messages/48: a quote's link back) opens its thread in the pane, at the message or the
//   line in it (?side=thread:<post id>#m<id>/<line>); on a phone, the message in its channel.
// - A #tag opens its notes in the pane (?side=tag:<tag>, components/TagSide.tsx); on a phone, the tag's page.
// - A to-do on Reminders opens in the pane (?side=todo:<line>:<note>, components/TodoSide.tsx); on a phone, on Calendar.
// - A quote opens as the link that says where it's from does, wherever it's clicked: a `> …` that ends with one
//   (lib/quote.ts), or a ![[Note#^id]]'s card. In a note's editor: components/link-press.ts.
import { useRouter } from '@tanstack/react-router'
import type { AnyRouter } from '@tanstack/react-router'
import { useCallback, useEffect } from 'react'
import { toast } from 'sonner'
import { findMessage } from '#/functions/messages'
import { newNote } from '#/functions/notes'
import { placed } from '#/hooks/use-near'
import { findShownFile } from '#/lib/find-file'
import { sideThread, threadSide } from '#/lib/ask-note'
import { linkedNote } from '#/lib/nocha-links'
import { noteSlug, parseLink, resolveNote } from '#/lib/note-links'
import { hasThreadAt } from '#/lib/channel-link'
import { FILE_LINK, fileAt, fileKind, fileSide, mayBeFile } from '#/lib/note-files'
import type { ShownFile } from '#/lib/note-files'
import { closeSide, listName, sideSlug } from '#/lib/note-list'
import { openOverlay } from '#/lib/overlay'
import { sideTag, tagAt, tagKey, tagSide } from '#/lib/tags'
import { isWide } from '#/lib/viewport'


/** What a click tells: where it was and with which keys. */
export type Click = { target: EventTarget | null; metaKey: boolean; ctrlKey: boolean }

/** Marks the pane's element: a click inside it opens the next note in the pane. */
export const SIDE_PANE_ATTR = 'data-side-pane'
export const inPane = (c?: Click) => !!(c?.target as Element | null)?.closest?.(`[${SIDE_PANE_ATTR}]`)

const notePath = (slug: string) => '/notes/' + slug.split('/').map(encodeURIComponent).join('/')

function open(router: AnyRouter, slug: string, click?: Click, line?: string) {
  const here = router.history.location
  const fromPane = inPane(click)
  // On a phone a thread about the note is over it.
  if (!isWide() && !line && sideThread(sideSlug(router) ?? '') !== null && decodeURIComponent(here.pathname) === decodeURIComponent(notePath(slug))) return closeSide(router)
  if (!isWide() || click?.metaKey || click?.ctrlKey) {
    router.navigate({ to: '/notes/$', params: { _splat: slug }, search: {}, hash: line })
    return
  }
  // The page's own note: it's already in front of you (at the line, if one is named), also from a thread or a tag beside it.
  const side = sideSlug(router) ?? ''
  if ((!fromPane || sideThread(side) !== null || sideTag(side) !== null) && decodeURIComponent(here.pathname) === decodeURIComponent(notePath(slug))) {
    if (line) router.history.push(`${here.pathname}${here.search}#${encodeURIComponent(line)}`)
    return
  }
  openBeside(router, line ? `${slug}#${line}` : slug, fromPane)
}

/** Opens a note or a file (`side`: as ?side has it) in the pane. */
function openBeside(router: AnyRouter, side: string, fromPane: boolean) {
  const here = router.history.location
  // The page stays as it is (and where it was scrolled); only the pane changes. Opened from the
  // page, it replaces whatever was beside it (a thread); from the pane, it stacks (lib/overlay.ts).
  const open = new URLSearchParams(here.search).has('side') || hasThreadAt(here.pathname)
  // A list keeps its own (its order, what's typed in its box), and To-do how many it shows.
  const search = new URLSearchParams(listName(here.pathname, []) || here.pathname === '/todo' ? here.search : '')
  // A channel opened at a message still loads back to it.
  const at = new URLSearchParams(here.search).get('at')
  if (at) search.set('at', at)
  search.set('side', side)
  const hash = fromPane ? '' : here.hash ? `#${here.hash.replace(/^#/, '')}` : ''
  openOverlay(router, `${here.pathname}?${search}${hash}`, { open, stack: fromPane })
}

/** A quote that opens where it's from (server/markdown.server.ts). */
export const QUOTE_FROM = '.quote-from, .embed:not(.embed-missing)'
const CONTROL = 'a, button, input, textarea, select, label, summary, audio, video, [data-selecting]'

/** The link of the quote clicked, unless the click was on something in it that does its own thing. */
function quoteLink(target: Element | null) {
  if (!target?.closest || target.closest(CONTROL)) return null
  const quote = target.closest(QUOTE_FROM)
  return quote?.matches('.embed') ? quote.querySelector<HTMLAnchorElement>('.embed-head a') : ([...(quote?.querySelectorAll('a') ?? [])].at(-1) ?? null)
}

const MESSAGE = /^\/(?:messages|m)\/(\d+)$/

/**
 * Opens a link in a text to a page of Nocha: a message, a note or a tag beside the page, by the rule above; any other page in place.
 * `from`: the page a thread's ‹ names, when it takes the whole screen.
 */
export async function openNochaLink(router: AnyRouter, href: string, click?: Click, from?: 'todo') {
  const url = new URL(href, 'http://x')
  const id = MESSAGE.exec(url.pathname)?.[1]
  const inPlace = () => router.history.push(href, { from })
  if (!isWide() || click?.metaKey || click?.ctrlKey) return inPlace()
  const note = linkedNote(href)
  if (note) return open(router, note.slug, click, note.line)
  const tag = tagAt(url.pathname)
  if (!id && !tag) return inPlace()
  const fromPane = inPane(click)
  if (tag) {
    // The page's own tag is already in front of you.
    const own = tagAt(router.history.location.pathname)
    if (!fromPane && own && tagKey(own) === tagKey(tag)) return
    return openBeside(router, tagSide(tag), fromPane)
  }
  const here = router.history.location.href
  const hit = await findMessage({ data: Number(id) }).catch(() => null)
  // Gone somewhere else meanwhile.
  if (router.history.location.href !== here) return
  // Gone, or no answer: its page says so.
  if (!hit) return inPlace()
  const line = url.searchParams.get('b')
  openBeside(router, `${threadSide(hit.thread ?? hit.id)}#m${hit.id}${line ? `/${line}` : ''}`, fromPane)
}

/** Opens a note by its slug (noteSlug of its id), by the rule above; at `line` (what follows `#` in a link), if given. */
export function useOpenNote() {
  const router = useRouter()
  return useCallback((slug: string, click?: Click, line?: string) => open(router, slug, click, line), [router])
}

/** Opens a file beside the page. */
export function useOpenFile() {
  const router = useRouter()
  return useCallback((file: ShownFile, click?: Click) => openBeside(router, fileSide(file), inPane(click)), [router])
}

/** Opens a to-do (`side`: lib/todo-side.ts) beside the page on a computer; on a phone, or with ⌘, `href`: its day on Calendar. */
export function openTodo(router: AnyRouter, side: string, href: string, click?: Click) {
  if (!isWide() || click?.metaKey || click?.ctrlKey) return router.history.push(href)
  openBeside(router, side, inPane(click))
}

/** Makes the note a link names (folder/title, as written) and opens it. */
async function createAndOpen(router: AnyRouter, name: string, click?: Click) {
  const slash = name.lastIndexOf('/')
  const r = await newNote({ data: { folder: slash < 0 ? '' : name.slice(0, slash), title: name.slice(slash + 1) } })
  if (!r.ok) return void toast.error(r.error)
  await router.invalidate()
  open(router, noteSlug(r.id), click)
}

/** Scrolls to the section a link names, in the article it's in (the page and the pane beside it can show the same one). */
export function goToFootnote(pressed: HTMLElement) {
  // A quoted note has its own.
  const text = (el: Element) => el.closest('.md, .embed')
  const there = pressed.matches('.footnote') ? 'li[data-footnote]' : 'button.footnote'
  const to = [...(text(pressed)?.querySelectorAll<HTMLElement>(there) ?? [])].find((el) => el.dataset.footnote === pressed.dataset.footnote && text(el) === text(pressed))
  if (!to) return
  to.scrollIntoView({ block: 'center' })
  to.classList.add('footnote-here')
  setTimeout(() => to.classList.remove('footnote-here'), 1500)
}

export function goToSection(link: Element) {
  const heading = link.closest('[data-article]')?.querySelector(`[data-heading="${link.getAttribute('data-section')}"]`)
  if (!heading) return false
  heading.scrollIntoView({ block: 'start' })
  placed()
  return true
}

/** Opens a [[link]] by what it says: its note (beside the page on a computer), or a file's ([[report.pdf]]). One to a note
 *  that isn't there yet makes it, as in Obsidian. */
export function useOpenLink(notes: Parameters<typeof resolveNote>[1]) {
  const router = useRouter()
  return async (target: string, click?: Click) => {
    const { note: name, heading } = parseLink(target)
    if (!name) return
    const id = resolveNote(name, notes)?.id
    if (id) return open(router, noteSlug(id), click, heading || undefined)
    const file = mayBeFile(name) ? await findShownFile(target) : null
    if (!file) return void createAndOpen(router, name, click)
    if (fileKind(file.name) && isWide() && !click?.metaKey && !click?.ctrlKey) openBeside(router, fileSide(file), inPane(click))
    else window.open(file.url, '_blank', 'noopener')
  }
}

/** Catches clicks on a.wikilink (and a.tag, and a file's) anywhere in the page. Mount once (the root layout). */
export function useWikilinkClicks() {
  const router = useRouter()
  useEffect(() => {
    // A click that only clears a selection, or ends one, isn't one on the quote.
    let hadSelection = false
    const selecting = () => document.getSelection()?.isCollapsed === false
    const onDown = () => (hadSelection = selecting())
    const onClick = (e: MouseEvent) => {
      // Already handled (a long-press menu, a page's own handler), or meant for a new tab.
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const from = quoteLink(e.target as Element | null)
      if (from) {
        if (!hadSelection && !selecting()) from.click()
        return
      }
      // A footnote's number goes to its words, and their ↩ back (server/markdown.server.ts draw).
      const note = (e.target as Element | null)?.closest?.<HTMLElement>('button.footnote, button.footnote-back')
      if (note) {
        e.preventDefault()
        goToFootnote(note)
        return
      }
      // A picture from the web that waits to be asked for (server/markdown.server.ts webPictures).
      const picture = (e.target as Element | null)?.closest?.<HTMLElement>('button.web-picture')
      if (picture) {
        e.preventDefault()
        const img = document.createElement('img')
        img.alt = picture.dataset.alt ?? ''
        img.src = picture.dataset.src ?? ''
        return picture.replaceWith(img)
      }
      // A saved article's link to a section of its own.
      const section = (e.target as Element | null)?.closest?.('a.section-link')
      if (section) {
        if (goToSection(section)) e.preventDefault()
        return
      }
      // A ~channel or a /folder: its page, in place. A #tag: its notes, beside. A [link](/address) to a page of Nocha: openNochaLink.
      const tag = (e.target as Element | null)?.closest?.<HTMLAnchorElement>('a.tag, a.place-link, a.nocha-link')
      if (tag) {
        e.preventDefault()
        return void openNochaLink(router, tag.pathname + tag.search + tag.hash, e)
      }
      const link = (e.target as Element | null)?.closest?.<HTMLAnchorElement>(FILE_LINK)
      if (link) {
        const file = fileAt(link.pathname)
        if (!file || !fileKind(file.name) || !isWide()) return
        e.preventDefault()
        return openBeside(router, fileSide(file), inPane(e))
      }
      const a = (e.target as Element | null)?.closest?.<HTMLAnchorElement>('a.wikilink')
      if (!a) return
      e.preventDefault()
      if (a.classList.contains('wikilink-missing')) return void createAndOpen(router, a.dataset.note ?? '', e)
      const slug = decodeURIComponent(a.pathname.replace(/^\/notes\//, ''))
      open(router, slug, e, a.hash ? decodeURIComponent(a.hash.slice(1)) : undefined)
    }
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('click', onClick)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('click', onClick)
    }
  }, [router])
}
