// @vitest-environment happy-dom
// A channel's row dragged onto a section of mine, and out of one (components/channel-drag.ts).
import { pressToast, router, server, toast } from './ui'
import { createEvent, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it } from 'vitest'
import type { PanelSection } from '#/functions/sections'
const { dragChannel, useChannelDrop } = await import('#/components/channel-drag')

const item = (ref: string) => ({ kind: 'channel' as const, ref })
const home: PanelSection = { id: 1, name: 'Home', items: [item('trips'), item('yoga')] }
const work: PanelSection = { id: 2, name: 'Work', items: [] }

function Place({ to, name }: { to: PanelSection | null; name: string }) {
  const { over, drop } = useChannelDrop(to)
  return <div {...drop} data-over={over}>{name}</div>
}
const show = () =>
  render(
    <>
      <a href="/a" {...dragChannel({ id: 'football', name: '#football' })}>football</a>
      <a href="/b" {...dragChannel({ id: 'trips', name: '#trips', from: home })}>trips</a>
      <Place to={home} name="Home" />
      <Place to={work} name="Work" />
      <Place to={null} name="Channels" />
    </>,
  )
/** Drags one onto the other; whether it could be dropped there. */
const drag = (what: string, onto: string) => {
  const types: string[] = []
  const dataTransfer = { types, setData: (t: string) => types.push(t) }
  fireEvent.dragStart(screen.getByText(what), { dataTransfer })
  const place = screen.getByText(onto)
  const over = createEvent.dragOver(place, { dataTransfer })
  fireEvent(place, over)
  if (over.defaultPrevented) {
    expect(place.dataset.over).toBe('true')
    fireEvent.drop(place, { dataTransfer })
    expect(place.dataset.over).toBe('false')
  }
  fireEvent.dragEnd(screen.getByText(what), { dataTransfer })
  return over.defaultPrevented
}

it('onto a section: it goes there, and Undo takes it out', async () => {
  show()
  expect(drag('football', 'Home')).toBe(true)
  await waitFor(() => expect(toast).toHaveBeenCalledOnce())
  expect(server.putInSection).toHaveBeenCalledExactlyOnceWith({ data: { id: 1, item: item('football'), on: true } })
  expect(router.invalidate).toHaveBeenCalled()
  pressToast()
  await waitFor(() => expect(server.putInSection).toHaveBeenLastCalledWith({ data: { id: 1, item: item('football'), on: false } }))
})

it('from a section to another: Undo puts it back in its place', async () => {
  show()
  expect(drag('trips', 'Work')).toBe(true)
  await waitFor(() => expect(toast).toHaveBeenCalledOnce())
  pressToast()
  await waitFor(() => expect(server.sortSection).toHaveBeenCalledExactlyOnceWith({ data: { id: 1, items: home.items } }))
  expect(server.putInSection).toHaveBeenLastCalledWith({ data: { id: 1, item: item('trips'), on: true } })
})

it('from a section onto Channels: out of it', async () => {
  show()
  expect(drag('trips', 'Channels')).toBe(true)
  await waitFor(() => expect(server.putInSection).toHaveBeenCalledExactlyOnceWith({ data: { id: 1, item: item('trips'), on: false } }))
})

it('onto where it already is: nothing', () => {
  show()
  expect(drag('trips', 'Home')).toBe(false)
  expect(drag('football', 'Channels')).toBe(false)
})

it('something else dragged over a section: nothing', () => {
  show()
  const over = createEvent.dragOver(screen.getByText('Home'), { dataTransfer: { types: ['text/plain'] } })
  fireEvent(screen.getByText('Home'), over)
  expect(over.defaultPrevented).toBe(false)
})
