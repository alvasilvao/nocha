// @vitest-environment happy-dom
// Nothing at an address: said one way (components/PageNotice.tsx NotHere), with a way out.
import './ui'
import fs from 'node:fs'
import path from 'node:path'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { NotHere } from '#/components/PageNotice'

it('beside a page, Back closes it', () => {
  const close = vi.fn()
  render(<NotHere what="thread" onClose={close} />)
  expect(screen.getByText('This thread isn’t here')).toBeTruthy()
  expect(screen.queryByText('Home')).toBeNull()
  fireEvent.click(screen.getByText('Back'))
  expect(close).toHaveBeenCalledOnce()
})

it('a page has Home', () => {
  render(<NotHere what="note" />)
  expect(screen.getByText('Home')).toBeTruthy()
})

it('no page says it its own way', () => {
  const src = path.resolve(import.meta.dirname, '../src')
  const own = ['components', 'routes'].flatMap((d) =>
    (fs.readdirSync(path.join(src, d), { recursive: true }) as string[])
      .filter((f) => f.endsWith('.tsx') && /(?:>|\n)\s*(?:That (?:post|thread|message|note) is gone|No such )|There’s no \w+ at this address/.test(fs.readFileSync(path.join(src, d, f), 'utf8')))
      .map((f) => `${d}/${f}`),
  )
  expect(own).toEqual([])
})
