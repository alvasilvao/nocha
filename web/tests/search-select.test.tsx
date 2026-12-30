// @vitest-environment happy-dom
// A long list of models (OpenRouter's) has a box to search in; a short one is the plain dropdown.
import './ui'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { ModelPicker } from '#/components/ModelSelect'

const options = Array.from({ length: 30 }, (_, i) => ({ value: `openrouter/a/model-${i}`, label: `Maker: Model ${i}` }))

it('finds by any of the words, and Enter picks', () => {
  const onChange = vi.fn()
  render(<ModelPicker label="Model" value="openrouter/a/model-3" onChange={onChange} options={options} />)
  fireEvent.click(screen.getByRole('combobox', { name: 'Model' }))
  expect(screen.getAllByRole('option')).toHaveLength(30)
  expect(screen.getByRole('option', { selected: true }).textContent).toBe('Maker: Model 3')
  const box = screen.getByRole('textbox', { name: 'Search: Model' })
  fireEvent.change(box, { target: { value: '29 maker' } })
  expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Maker: Model 29'])
  fireEvent.keyDown(box, { key: 'Enter' })
  expect(onChange).toHaveBeenCalledExactlyOnceWith('openrouter/a/model-29')
  expect(screen.queryByRole('listbox')).toBeNull()
})

it('is the plain dropdown for a few', () => {
  render(<ModelPicker label="Model" value="" onChange={() => {}} options={options.slice(0, 5)} />)
  fireEvent.click(screen.getByRole('combobox'))
  expect(screen.queryByRole('textbox')).toBeNull()
})
