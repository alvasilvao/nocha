// @vitest-environment happy-dom
// A section's name and icon, asked together (components/Ask.tsx, components/IconPick.tsx, lib/section-icon.ts).
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { AskHost, askText } from '#/components/Ask'
import list from '#/lib/emoji-list.json'
import { joinIcon, lastEmoji, splitIcon } from '#/lib/section-icon'

describe('a name with an icon', () => {
  it('is the emoji it starts with, whole, and the rest', () => {
    expect(splitIcon('🚴 Cycling')).toEqual({ icon: '🚴', name: 'Cycling' })
    expect(splitIcon('👩‍🚀Space')).toEqual({ icon: '👩‍🚀', name: 'Space' })
    expect(splitIcon('🇮🇹 Italy')).toEqual({ icon: '🇮🇹', name: 'Italy' })
    for (const name of ['Cycling', '2027 plans', '🚴', '']) expect(splitIcon(name)).toEqual({ icon: '', name })
  })
  it('is read back whole for every emoji there is to pick', () => {
    const all = (list as [string, [string, string, string][]][]).flatMap(([, es]) => es.map(([e]) => e))
    expect(all.length).toBeGreaterThan(1800)
    expect(all.filter((e) => splitIcon(joinIcon(e, 'Name')).icon !== e)).toEqual([])
  })
  it('joins back, one typed in front going first', () => {
    expect(joinIcon('🚴', ' Cycling ')).toBe('🚴 Cycling')
    expect(joinIcon('', 'Cycling')).toBe('Cycling')
    expect(joinIcon('🚴', '🎧 Music')).toBe('🎧 Music')
    expect(lastEmoji('🚴🎧')).toBe('🎧')
    expect(lastEmoji('ab')).toBe('')
  })
})

it('asks both: an emoji tapped, another typed, or taken off', async () => {
  render(<AskHost />)
  const ask = async (value: string) => {
    const answer = askText({ title: 'Name and icon', value, action: 'Save', icon: true })
    return { answer, name: await screen.findByRole<HTMLInputElement>('textbox', { name: 'Name and icon' }) }
  }
  const save = () => fireEvent.click(screen.getByText('Save'))

  let a = await ask('')
  fireEvent.click(screen.getByText('📚'))
  expect((screen.getByText('Save') as HTMLButtonElement).disabled).toBe(true)
  fireEvent.change(a.name, { target: { value: 'Reading' } })
  save()
  expect(await a.answer).toBe('📚 Reading')

  a = await ask('🦊 Animals')
  expect(a.name.value).toBe('Animals')
  // One of all of them, found by its name: Enter picks it, and doesn't save yet.
  expect(screen.getByText('🦊').getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(screen.getByText('All icons'))
  expect(await screen.findByLabelText('fox')).toBeTruthy()
  const find = screen.getByLabelText('Find an icon')
  fireEvent.change(find, { target: { value: 'bear' } })
  await waitFor(() => expect(screen.queryByLabelText('fox')).toBeNull())
  fireEvent.keyDown(find, { key: 'Enter' })
  expect(screen.getByText('🐻').getAttribute('aria-pressed')).toBe('true')
  save()
  expect(await a.answer).toBe('🐻 Animals')

  a = await ask('📚 Reading')
  fireEvent.click(screen.getByText('📚'))
  save()
  expect(await a.answer).toBe('Reading')
})
