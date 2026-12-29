// @vitest-environment happy-dom
// Rows and sections of the side panel dragged with a mouse (components/panel-drag.tsx).
import { pressToast, router, server, toast } from './ui'
import { createEvent, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it } from 'vitest'
import type { PanelSection, SectionItem } from '#/functions/sections'
const { DropLine, dragRow, dragSection, itemKey, placed, useRowDrop, useSectionDrop } = await import('#/components/panel-drag')

const channel = (ref: string) => ({ kind: 'channel' as const, ref })
const note = (ref: string) => ({ kind: 'note' as const, ref })
const home: PanelSection = { id: 1, name: 'Home', items: [channel('trips'), channel('yoga'), note('Boat')] }
const work: PanelSection = { id: 2, name: 'Work', items: [note('Plan'), note('Boat')] }
const bare: PanelSection = { id: 3, name: 'Bare', items: [] }

const stars = [channel('a'), note('Plan'), channel('yoga'), channel('b')]

type To = Parameters<typeof useRowDrop>[0]
/** A list whose rows are 10px tall, one under the other, from 0. */
function List({ to, name, items, folded, stars }: { to: To; name: string; items: SectionItem[]; folded?: boolean; stars?: SectionItem[] }) {
  const { over, line, drop } = useRowDrop(to, items, stars)
  return (
    <div {...drop} data-testid={name} data-over={over} data-panel-section={typeof to === 'object' ? to.id : undefined}>
      <DropLine at={line} />
      {typeof to === 'object' && <button {...dragSection(to.id)}>{name}</button>}
      {!folded && items.map((i) => <a key={itemKey(i)} href="/" {...dragRow({ item: i, name: i.ref, from: to, elsewhere: i.ref === 'yoga' })}>{`${name} ${i.ref}`}</a>)}
    </div>
  )
}
function Mine({ folded }: { folded?: boolean }) {
  const { line, drop } = useSectionDrop([1, 2, 3])
  return (
    <div {...drop} data-testid="mine">
      <DropLine at={line} />
      {[home, work, bare].map((s) => <List key={s.id} to={s} name={s.name} items={s.items} folded={folded} />)}
    </div>
  )
}
const show = (folded = false) => {
  const { container } = render(
    <>
      <Mine folded={folded} />
      <List to="starred" name="Starred" items={[channel('a'), channel('b')]} stars={stars} />
      <List to="starred" name="Starred page" items={[]} stars={stars} />
      <List to="channels" name="Channels" items={[channel('football'), channel('cycling'), channel('news')]} folded={folded} />
      <List to={'dms' as never} name="DMs" items={[channel('dm-tutor')]} />
      <List to={{ id: 4, name: 'Italian', items: [channel('dm-zoe')] }} name="Italian" items={[channel('dm-zoe')]} />
    </>,
  )
  const tall = (els: Iterable<Element>) => [...els].forEach((el, i) => (el.getBoundingClientRect = () => new DOMRect(0, i * 10, 100, 10)))
  for (const l of container.querySelectorAll('[data-testid]')) tall(l.querySelectorAll('a'))
  tall(container.querySelectorAll('[data-panel-section]'))
}

/** Drags one over the other at `y` and drops it; whether it could be, and where its line was. */
const drag = (what: string, onto: string, y = 0) => {
  const types: string[] = []
  const dataTransfer = { types, setData: (t: string) => types.push(t) }
  fireEvent.dragStart(screen.getByText(what), { dataTransfer })
  const place = screen.getByTestId(onto)
  const at = (e: Event) => Object.defineProperty(e, 'clientY', { value: y })
  const over = at(createEvent.dragOver(place, { dataTransfer }))
  fireEvent(place, over)
  const line = document.querySelector<HTMLElement>('[data-drop-line]')?.style.top ?? null
  if (over.defaultPrevented) fireEvent(place, at(createEvent.drop(place, { dataTransfer })))
  expect(document.querySelector('[data-drop-line]')).toBeNull()
  fireEvent.dragEnd(screen.getByText(what), { dataTransfer })
  return { ok: over.defaultPrevented, line }
}

it('placed: before another, last, or where it was', () => {
  expect(placed(['a', 'b', 'c'], 'c', 'a')).toEqual(['c', 'a', 'b'])
  expect(placed(['a', 'b', 'c'], 'a', null)).toEqual(['b', 'c', 'a'])
  expect(placed(['a', 'b', 'c'], 'b', 'b')).toEqual(['a', 'b', 'c'])
  expect(placed(['a', 'b', 'c'], 'a', 'b')).toEqual(['a', 'b', 'c'])
  expect(placed(['a'], 'x', 'a')).toEqual(['x', 'a'])
})

it('in its own list: a new order, with a line where it lands', async () => {
  show()
  expect(drag('Channels news', 'Channels', 12)).toEqual({ ok: true, line: '10px' })
  expect(server.orderChannels).toHaveBeenCalledExactlyOnceWith({ data: ['football', 'news', 'cycling'] })
  drag('Starred a', 'Starred', 19)
  expect(server.orderStars).toHaveBeenCalledExactlyOnceWith({ data: [channel('b'), channel('a')] })
  drag('Home Boat', 'Home', 0)
  expect(server.sortSection).toHaveBeenCalledExactlyOnceWith({ data: { id: 1, items: [note('Boat'), channel('trips'), channel('yoga')] } })
  await waitFor(() => expect(router.invalidate).toHaveBeenCalledTimes(3))
  expect(server.putInSection).not.toHaveBeenCalled()
})

it('dropped where it already is: nothing', () => {
  show()
  drag('Channels cycling', 'Channels', 12)
  drag('Channels cycling', 'Channels', 17)
  expect(server.orderChannels).not.toHaveBeenCalled()
})

it('a channel into a section, at its place; Undo takes it out', async () => {
  show()
  expect(drag('Channels football', 'Home', 12).line).toBe('10px')
  await waitFor(() => expect(toast).toHaveBeenCalledOnce())
  expect(server.putInSection).toHaveBeenCalledExactlyOnceWith({ data: { id: 1, item: channel('football'), on: true } })
  expect(server.sortSection).toHaveBeenCalledExactlyOnceWith({ data: { id: 1, items: [channel('trips'), channel('football'), channel('yoga'), note('Boat')] } })
  pressToast()
  await waitFor(() => expect(server.putInSection).toHaveBeenLastCalledWith({ data: { id: 1, item: channel('football'), on: false } }))
})

it('from a section to an empty one: Undo puts it back in its place', async () => {
  show()
  expect(drag('Home trips', 'Bare')).toEqual({ ok: true, line: null })
  await waitFor(() => expect(toast).toHaveBeenCalledOnce())
  expect(server.sortSection).not.toHaveBeenCalled()
  pressToast()
  await waitFor(() => expect(server.sortSection).toHaveBeenCalledExactlyOnceWith({ data: { id: 1, items: home.items } }))
  expect(server.putInSection).toHaveBeenLastCalledWith({ data: { id: 1, item: channel('trips'), on: true } })
})

it('a note to a section that has it too: one there, out of the other; Undo leaves both', async () => {
  show()
  drag('Home Boat', 'Work', 0)
  await waitFor(() => expect(toast).toHaveBeenCalledOnce())
  expect(server.putInSection).toHaveBeenLastCalledWith({ data: { id: 1, item: note('Boat'), on: false } })
  expect(server.sortSection).toHaveBeenLastCalledWith({ data: { id: 2, items: [note('Boat'), note('Plan')] } })
  pressToast()
  await waitFor(() => expect(server.sortSection).toHaveBeenLastCalledWith({ data: { id: 1, items: home.items } }))
  expect(server.sortSection).toHaveBeenCalledWith({ data: { id: 2, items: work.items } })
  expect(server.putInSection).not.toHaveBeenCalledWith({ data: { id: 2, item: note('Boat'), on: false } })
})

it('out of a section onto Channels: at its place there, also last', async () => {
  show()
  drag('Home trips', 'Channels', 29)
  await waitFor(() => expect(toast).toHaveBeenCalledOnce())
  expect(server.putInSection).toHaveBeenCalledExactlyOnceWith({ data: { id: 1, item: channel('trips'), on: false } })
  expect(server.orderChannels).toHaveBeenCalledExactlyOnceWith({ data: ['football', 'cycling', 'news', 'trips'] })
})

it('out of a section onto Channels, a DM or a starred one: just out', async () => {
  show()
  expect(drag('Home yoga', 'Channels', 12)).toEqual({ ok: true, line: null })
  await waitFor(() => expect(toast).toHaveBeenCalledOnce())
  expect(server.orderChannels).not.toHaveBeenCalled()
})

it('a channel onto Starred: starred, at its place; Undo unstars it', async () => {
  show()
  expect(drag('Channels news', 'Starred', 12)).toEqual({ ok: true, line: '10px' })
  await waitFor(() => expect(toast).toHaveBeenCalledOnce())
  expect(server.setStarred).toHaveBeenCalledExactlyOnceWith({ data: { ...channel('news'), on: true } })
  expect(server.orderStars).toHaveBeenCalledExactlyOnceWith({ data: [channel('a'), channel('news'), channel('b')] })
  expect(server.putInSection).not.toHaveBeenCalled()
  pressToast()
  await waitFor(() => expect(server.setStarred).toHaveBeenLastCalledWith({ data: { ...channel('news'), on: false } }))
})

it('a starred channel out of a section onto Starred: Undo puts it back, still starred', async () => {
  show()
  drag('Home yoga', 'Starred', 0)
  await waitFor(() => expect(toast).toHaveBeenCalledOnce())
  expect(server.putInSection).toHaveBeenCalledExactlyOnceWith({ data: { id: 1, item: channel('yoga'), on: false } })
  expect(server.orderStars).toHaveBeenLastCalledWith({ data: [channel('yoga'), channel('a'), channel('b')] })
  pressToast()
  await waitFor(() => expect(server.sortSection).toHaveBeenCalledExactlyOnceWith({ data: { id: 1, items: home.items } }))
  expect(server.orderStars).toHaveBeenLastCalledWith({ data: stars })
  expect(server.setStarred).not.toHaveBeenCalled()
})

it('a note onto Starred: starred, and still in its section; one starred already: nothing', async () => {
  show()
  expect(drag('Home Boat', 'Starred', 12)).toEqual({ ok: true, line: null })
  await waitFor(() => expect(toast).toHaveBeenCalledOnce())
  expect(server.setStarred).toHaveBeenCalledExactlyOnceWith({ data: { ...note('Boat'), on: true } })
  expect(server.putInSection).not.toHaveBeenCalled()
  expect(server.orderStars).not.toHaveBeenCalled()
  expect(drag('Work Plan', 'Starred').ok).toBe(false)
})

it("onto the Starred page's row: starred, with no place", async () => {
  show()
  expect(drag('Channels news', 'Starred page')).toEqual({ ok: true, line: null })
  await waitFor(() => expect(toast).toHaveBeenCalledOnce())
  expect(server.setStarred).toHaveBeenCalledExactlyOnceWith({ data: { ...channel('news'), on: true } })
  expect(server.orderStars).not.toHaveBeenCalled()
  expect(drag('Starred a', 'Starred page').ok).toBe(false)
})

it('a DM into a section: added; from one to another: out of the first; onto Starred: still in its section', async () => {
  show()
  drag('DMs dm-tutor', 'Bare')
  await waitFor(() => expect(toast).toHaveBeenCalledOnce())
  expect(toast.mock.lastCall![0]).toBe('dm-tutor added to Bare')
  expect(server.putInSection).toHaveBeenCalledExactlyOnceWith({ data: { id: 3, item: channel('dm-tutor'), on: true } })
  drag('Italian dm-zoe', 'Starred', 0)
  await waitFor(() => expect(toast).toHaveBeenCalledTimes(2))
  expect(server.putInSection).toHaveBeenCalledOnce()
  drag('Italian dm-zoe', 'Bare')
  await waitFor(() => expect(toast).toHaveBeenCalledTimes(3))
  expect(server.putInSection).toHaveBeenLastCalledWith({ data: { id: 4, item: channel('dm-zoe'), on: false } })
})

it('what has no place there: nothing', () => {
  show()
  expect(drag('Home Boat', 'Channels').ok).toBe(false) // a note
  expect(drag('Starred a', 'Channels').ok).toBe(false)
  expect(drag('Home', 'Channels').ok).toBe(false) // a section
})

it('a section by its name, among the others', async () => {
  show()
  expect(drag('Bare', 'mine', 2)).toEqual({ ok: true, line: '0px' })
  await waitFor(() => expect(server.sortSections).toHaveBeenCalledExactlyOnceWith({ data: [3, 1, 2] }))
})

it('something else dragged over a section: nothing', () => {
  show()
  const over = createEvent.dragOver(screen.getByTestId('Home'), { dataTransfer: { types: ['text/plain'] } })
  fireEvent(screen.getByTestId('Home'), over)
  expect(over.defaultPrevented).toBe(false)
})
