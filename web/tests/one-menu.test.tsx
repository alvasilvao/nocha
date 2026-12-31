// @vitest-environment happy-dom
// One menu for each kind of thing, wherever it's shown: a link in a note's text and in a post, a post in any list.
import { longPress, message, root, router, server } from './ui'
import fs from 'node:fs'
import path from 'node:path'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it } from 'vitest'
import { MessageItem } from '#/components/MessageItem'
import { NoteLinkMenu } from '#/components/NoteLinkMenu'

beforeEach(() => {
  const boat = { id: 'Trips/Boat', title: 'Boat', folder: 'Trips' }
  Object.assign(root, { notesTree: { folders: ['Trips'], notes: [boat], channels: [], posts: {}, tags: [], version: 1 }, noteReminders: { 'Trips/Boat': 5 } })
})
const names = () => screen.getAllByRole('menuitem').map((i) => i.querySelector('span')?.textContent).filter(Boolean)
const menuOf = async (el: Element) => {
  fireEvent.contextMenu(el, { clientX: 5, clientY: 5 })
  await screen.findByRole('menu')
  const list = names()
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
  return list
}

const LINKS = {
  note: '<a href="/notes/trips/boat" class="wikilink" data-note="Trips/Boat">it</a>',
  'note not written': '<a href="/notes/nope" class="wikilink wikilink-missing" data-note="Nope">it</a>',
  tag: '<a href="/tags/sea" class="tag" data-tag="sea">it</a>',
  folder: '<a href="/folders/trips" class="place-link" data-place="trips">it</a>',
  file: '<a href="/api/file/Attachments/plan.pdf" class="file-link">it</a>',
  website: '<a href="https://example.com/x">it</a>',
  mail: '<a href="mailto:ana@example.com">it</a>',
}
it('anchors a right-click in viewport coordinates outside the transformed Catch up card', async () => {
  render(
    <div style={{ willChange: 'transform' }}>
      <MessageItem m={message({ html: `<p>See ${LINKS.website}</p>` })} />
    </div>,
  )
  fireEvent.contextMenu(screen.getByText('it'), { clientX: 420, clientY: 310 })
  const menu = await screen.findByRole('menu')
  const anchor = document.getElementById(menu.getAttribute('aria-labelledby')!)!
  expect(anchor.parentElement === document.body).toBe(true)
  expect([anchor.style.left, anchor.style.top]).toEqual(['420px', '310px'])
})

it.each(Object.entries(LINKS))('a link to a %s: in a post, the lines it has in a note, then the post’s', async (_, html) => {
  const text = render(<NoteLinkMenu><div className="md" dangerouslySetInnerHTML={{ __html: html }} /></NoteLinkMenu>)
  const inNote = await menuOf(screen.getByText('it'))
  text.unmount()
  render(<MessageItem m={message({ html: `<p>See ${html}</p>` })} />)
  const inPost = await menuOf(screen.getByText('it'))
  expect(inNote.length).toBeGreaterThan(1)
  expect(inPost.slice(0, inNote.length)).toEqual(inNote)
  expect(inPost.slice(inNote.length)).toEqual(['Add to To-do', 'Remind me…', 'Save as note', 'Copy text'])
})

it('in a post, “Remind me” on a linked note is about the note, the message’s about the message', async () => {
  render(<MessageItem m={message({ html: `<p>See ${LINKS.note}</p>` })} />)
  for (const [line, called, other] of [['Remind me', 'remindNote', 'setReminder'], ['Remind me…', 'setReminder', 'remindNote']]) {
    longPress(screen.getByText('it'))
    const sheet = await screen.findByRole('dialog')
    const button = [...sheet.querySelectorAll('button')].find((b) => b.querySelector('.truncate')?.textContent === line)!
    fireEvent.click(button)
    fireEvent.click(await screen.findByText('In 1 hour'))
    await waitFor(() => expect(server[called]).toHaveBeenCalledOnce())
    expect(server[other]).not.toHaveBeenCalled()
    server[called].mockClear()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  }
  expect(router.navigate).not.toHaveBeenCalled()
})

it('no page builds a menu by hand: they go through RowMenu.tsx', () => {
  const src = path.resolve(import.meta.dirname, '../src')
  const using = (what: RegExp) =>
    fs.readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx') && what.test(fs.readFileSync(path.join(src, f), 'utf8'))).sort()
  // A message's has reactions; the note's page opens its reminder from the time under the title.
  expect(using(/<PointMenu\b/)).toEqual(['components/MessageItem.tsx', 'components/RowMenu.tsx'])
  expect(using(/<MessageSheet\b/)).toEqual(['components/MessageItem.tsx', 'components/RowMenu.tsx', 'routes/notes.$.tsx'])
  // The lines that only one file should write.
  expect(using(/label: 'Move to folder…'/)).toEqual(['components/note-actions.tsx'])
  expect(using(/label: 'Copy tag'/)).toEqual(['components/tag-menu.tsx'])
  expect(using(/'Open the DM'/)).toEqual(['components/post-menu.tsx'])
})
