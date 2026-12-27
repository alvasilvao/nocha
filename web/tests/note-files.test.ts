// A file's address, and its name beside the page (lib/note-files.ts).
import { expect, it } from 'vitest'
import { fileAt, fileKind, fileSide, mayBeFile, sideFile } from '#/lib/note-files'

it('a file goes in ?side and comes back, a # in its name too (what follows one in ?side is a line)', () => {
  const file = fileAt('/api/file/Attachments/My%20plan%20%231.pdf')!
  expect(file).toMatchObject({ path: 'Attachments/My plan #1.pdf', name: 'My plan #1.pdf', folder: 'Attachments' })
  expect(fileSide(file)).not.toContain('#')
  expect(sideFile(fileSide(file))).toEqual(file)
  expect(sideFile('trips/boat')).toBeNull()
})

it('?side can’t lead out of the files', () => {
  for (const s of ['file:../events', 'file:%2e%2e/events', 'file:a/..%2F..%2Fevents', 'file:', 'file:/x', 'file:%zz']) expect(sideFile(s)).toBeNull()
  expect(fileAt('/api/events')).toBeNull()
})

it('knows what a browser shows, and what may be a file', () => {
  expect(['a.PNG', 'a.pdf', 'a.mp4', 'a.csv', 'a.zip'].map(fileKind)).toEqual(['image', 'page', 'video', undefined, undefined])
  expect(['a.pdf', 'Plan', 'Plan.md'].map(mayBeFile)).toEqual([true, false, false])
})
