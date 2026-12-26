// How many notes a folder has (lib/folder-counts.ts).
import { expect, it } from 'vitest'
import { notesIn } from '#/lib/folder-counts'

const note = (id: string) => ({ id, title: id.split('/').pop()!, folder: id.split('/').slice(0, -1).join('/') })

it('counts the notes in a folder and in the folders inside, not in one whose name starts the same', () => {
  const notes = ['Top', 'Work/Goals', 'Work/Boat/Costs/2026', 'Work/Boat/Plan', 'Workshop/Tools'].map(note)
  expect(['Work', 'Work/Boat', 'Work/Boat/Costs', 'Workshop', 'Empty'].map((f) => notesIn(f, notes))).toEqual([3, 2, 1, 1, 0])
  // Another list (a note added) is counted again.
  expect(notesIn('Empty', [...notes, note('Empty/New')])).toBe(1)
})
