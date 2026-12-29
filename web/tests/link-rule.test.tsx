// @vitest-environment happy-dom
// One rule for links in a text: what each opens, its look and its menu are the same in a post, a note, a saved article
// and a note's properties. A link that differs in one of them fails here.
import { enqueue, pressToast, root, router, toast } from './ui'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { EditorState } from '@codemirror/state'
import type { Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { linkSections } from '#/lib/article-sections'
import { linkKind } from '#/lib/nocha-links'

const loaded = (o?: { select?: (d: unknown) => unknown }) => (o?.select ? o.select(root) : root)
vi.doMock('@tanstack/react-router', () => ({ useRouter: () => router, useNavigate: () => router.navigate, useLoaderData: loaded, useRouterState: () => false, useMatch: () => undefined, getRouteApi: () => ({ useLoaderData: loaded }) }))
const { NoteLinkMenu } = await import('#/components/NoteLinkMenu')
const { Properties } = await import('#/components/Properties')
const { RowMenu } = await import('#/components/RowMenu')
const { livePreview } = await import('#/components/live-preview')
const { frontmatter } = await import('#/components/frontmatter')
const { isSaved, savedCss, setSavedUrls } = await import('#/lib/read-later')
const { useWikilinkClicks } = await import('#/hooks/use-open-note')
const { renderMarkdown } = await import('#/server/markdown.server')

const WEB = 'https://www.example.com/a?x=1'
const LINKS = [
  { href: WEB, kind: 'website', menu: ['Open link', 'Save to Read later', 'Copy link address'] },
  { href: 'mailto:ana@example.com', kind: 'mail', menu: ['Write an email', 'Copy email address'] },
  { href: '/messages/12', kind: 'beside', menu: ['Open link', 'Copy link address'] },
  { href: '/notes/trips/boat', kind: 'beside', menu: ['Open link', 'Copy link address'] },
  { href: '/calendar/week/2026-12-29', kind: 'page', menu: ['Open link', 'Copy link address'] },
]

beforeEach(() => {
  setSavedUrls([])
  Object.assign(root, {
    notesTree: { folders: [], notes: [{ id: 'Trips/Boat', title: 'Boat', folder: 'Trips' }], channels: [], posts: {}, tags: [], version: 1 },
    stars: [], sections: [], noteReminders: {},
  })
})
const names = async () => (await screen.findAllByRole('menuitem')).map((i) => i.querySelector('span')?.textContent)

const editor = (doc: string, ...extensions: Extension[]) => {
  const el = document.createElement('div')
  new EditorView({ parent: el, state: EditorState.create({ doc, selection: { anchor: doc.length }, extensions }) })
  return el
}
/** How a link is drawn, by the classes and addresses styles.css goes by. */
const drawn = (el: Element) => {
  const href = el.getAttribute('href') ?? el.getAttribute('data-href') ?? ''
  if (el.matches('.page-link, .cm-page-link')) return 'page'
  return /^http/.test(href) && (!!el.closest('.md') || el.matches('.text-link, .cm-mdlink')) ? 'website' : href.startsWith('mailto:') ? 'mail' : 'beside'
}

describe.each(LINKS)('a link to $href', ({ href, kind, menu }) => {
  const text = `[there](${href})\n\nend`
  const post = `<div class="md">${renderMarkdown(text)}</div>`
  const places: [string, () => string][] = [
    ['a post', () => post],
    ['a saved article', () => `<div class="md" data-article>${linkSections(renderMarkdown(text), 'https://site.com/x')}</div>`],
    ['a note', () => editor(text, markdown({ base: markdownLanguage }), livePreview([], () => null)).innerHTML],
  ]
  it('is of one kind', () => expect(linkKind(href)).toBe(kind))
  it.each(places)('in %s looks and has the menu of its kind', async (_name, html) => {
    const { container } = render(<NoteLinkMenu s={{ openLink: vi.fn() }}><div dangerouslySetInnerHTML={{ __html: html() }} /></NoteLinkMenu>)
    const link = container.querySelector('.md a, .cm-mdlink')!
    expect(drawn(link)).toBe(kind)
    fireEvent.contextMenu(link, { clientX: 5, clientY: 5 })
    expect(await names()).toEqual(menu)
  })
})

it('a note’s link has its : but for one with a sign of its own, a heading of the same note or a file', () => {
  const text = '[[Boat]] [[Boat|the boat]] [[Gone]] [[Jobs/Sea/2026-12-29|~sea]] [[#Up]] [[a.pdf]]'
  const marked = (el: Element, css: string) => [...el.querySelectorAll(css)].filter((a) => !a.hasAttribute('data-unmarked')).map((a) => a.textContent)
  const post = document.createElement('div')
  post.innerHTML = renderMarkdown(text)
  expect(marked(post, 'a.wikilink')).toEqual(['Boat', 'the boat', 'Gone'])
  const notes = [{ id: 'Trips/Boat', title: 'Boat', folder: 'Trips' }]
  const md = markdown({ base: markdownLanguage })
  expect(marked(editor(`${text}\n\nend`, md, livePreview(notes, () => null)), '.cm-wikilink')).toEqual(['Boat', 'the boat', 'Gone'])
})

it('an address in the properties too, edited or read', async () => {
  const body = `---\nurl: "${WEB}"\n---\nText`
  const edited = editor(body, frontmatter)
  expect(drawn(edited.querySelector('a')!)).toBe('website')
  render(<NoteLinkMenu s={{ openLink: vi.fn() }}><Properties body={body} /></NoteLinkMenu>)
  const link = screen.getByText(WEB)
  expect(drawn(link)).toBe('website')
  fireEvent.contextMenu(link, { clientX: 5, clientY: 5 })
  expect(await names()).toEqual(LINKS[0].menu)
})

it('a to-do’s row has a web link’s lines before its own', async () => {
  const model = { title: 'read it', actions: [{ label: 'Mark as done', onSelect: () => {} }], remind: null }
  render(<RowMenu<HTMLDivElement> model={model}>{(ref) => <div ref={ref}><div className="md">read <a href={WEB}>it</a></div></div>}</RowMenu>)
  fireEvent.contextMenu(screen.getByText('it'), { clientX: 5, clientY: 5 })
  expect(await names()).toEqual([...LINKS[0].menu, 'Mark as done'])
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
  fireEvent.contextMenu(screen.getByText('read'), { clientX: 5, clientY: 5 })
  await waitFor(async () => expect(await names()).toEqual(['Mark as done']))
})

it('a link that opens nothing has no menu', () => {
  for (const href of ['javascript:alert(1)', '//evil.com', '/\\evil.com', 'data:text/html,x']) expect(linkKind(href)).toBeNull()
})

describe('on Read later', () => {
  it('its menu takes it off, and Undo puts it back', async () => {
    setSavedUrls([WEB])
    render(<NoteLinkMenu s={{ openLink: vi.fn() }}><div className="md"><a href={WEB}>there</a></div></NoteLinkMenu>)
    fireEvent.contextMenu(screen.getByText('there'), { clientX: 5, clientY: 5 })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Remove from Read later' }))
    expect(isSaved(WEB)).toBe(false)
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Removed from Read later', expect.anything()))
    expect(enqueue).toHaveBeenLastCalledWith({ kind: 'later-remove', url: WEB })
    pressToast()
    expect(isSaved(WEB)).toBe(true)
    await waitFor(() => expect(enqueue).toHaveBeenLastCalledWith({ kind: 'later-add', url: WEB }))
  })

  it('its 📖 is by its address, which can’t end the rule', () => {
    const odd = 'https://e.com/"]{}*{display:none}\\'
    setSavedUrls([WEB, odd])
    const css = savedCss()
    expect(css).toContain(`.cm-mdlink[data-href="${WEB}"]`)
    expect(css).toContain('https://e.com/\\22 ]{}*{display:none}\\5c "')
    setSavedUrls([])
    expect(savedCss()).toBe('')
  })
})

describe('a saved article’s links to its own sections', () => {
  const at = 'https://www.shop.com/drip'
  const html = linkSections(
    renderMarkdown(`1. [What You *Actually* Control](${at}#what-you-control)\n2. [here](https://shop.com/drip/#grind-size)\n3. [Gone](${at}#gone)\n4. [Grind Size](https://other.com/#grind-size)\n\n## What You Actually Control\n\ntext\n\n## Grind Size\n\n## Grind Size`),
    at,
  )
  const el = document.createElement('div')
  el.innerHTML = html
  it('are matched by their words, else by their address; any other stays a website’s', () => {
    expect([...el.querySelectorAll('a')].map((a) => a.getAttribute('data-section'))).toEqual(['what-you-actually-control', 'grind-size', null, null])
    expect([...el.querySelectorAll('h2')].map((h) => h.getAttribute('data-heading'))).toEqual(['what-you-actually-control', 'grind-size', null])
  })
  it('go to the section, and have their own menu', async () => {
    const Page = () => {
      useWikilinkClicks()
      return <NoteLinkMenu s={{ openLink: vi.fn() }}><div className="md" data-article dangerouslySetInnerHTML={{ __html: html }} /></NoteLinkMenu>
    }
    render(<Page />)
    expect(fireEvent.click(screen.getByText('here'))).toBe(false)
    expect(vi.mocked(Element.prototype.scrollIntoView).mock.contexts).toEqual([document.querySelector('[data-heading="grind-size"]')])
    fireEvent.contextMenu(screen.getByText('here'), { clientX: 5, clientY: 5 })
    expect(await names()).toEqual(['Go to the section', 'Open on the website', 'Copy link address'])
  })
})
