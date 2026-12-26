// Search by name (lib/find-names.ts): folders, and the closest names when a search finds nothing; and a note's outline (lib/outline.ts).
import { describe, expect, it } from 'vitest'
import { closeNames, folderHits, lettersOff, plainFolders, namesUnder } from '#/lib/find-names'
import { outlineOf } from '#/lib/outline'

const note = (id: string) => ({ id, title: id.split('/').pop()!, folder: id.split('/').slice(0, -1).join('/') })

describe('folders', () => {
  const folders = ['Projects', 'Projects/Boat', 'Projects/Boat/Old boat', 'Jobs/Football', 'Jobs/Football/Threads', 'Study/Threads']

  it('leaves out channels and their Threads', () => {
    expect(plainFolders(folders, [{ folder: 'Jobs/Football' }])).toEqual(['Projects', 'Projects/Boat', 'Projects/Boat/Old boat', 'Study/Threads'])
  })

  it('are found by name, a word may be of a folder above; not with filters', () => {
    expect(folderHits(folders, 'boat')).toEqual(['Projects/Boat', 'Projects/Boat/Old boat'])
    expect(folderHits(folders, 'projects old')).toEqual(['Projects/Boat/Old boat'])
    expect(folderHits(folders, 'projects')).toEqual(['Projects'])
    expect(folderHits(folders, 'boat has:link')).toEqual([])
  })
})

describe('the closest names', () => {
  const all = {
    notes: ['Projects/Boat engine', 'Food/Café list', 'People/Emma', 'Daily/2026-12-26', 'Ideas/Summer route'].map(note),
    folders: ['Projects', 'Holidays'],
    channels: [{ name: 'football' }, { name: 'dm-tutor', dm: { label: 'Tutor' } }],
  }
  const names = (q: string) => closeNames(q, all).map((c) => c.name)

  it('forgives a letter wrong, missing, extra or swapped, and accents', () => {
    for (const q of ['engime', 'engne', 'enngine', 'egnine', 'boat engne']) expect(names(q)).toEqual(['Boat engine'])
    expect(names('caffe')).toEqual(['Café list'])
    expect(names('footbal')).toEqual(['football'])
    expect(names('hollidays')).toEqual(['Holidays'])
    expect(names('tuter')).toEqual(['Tutor'])
  })

  it('forgives a word remembered wrong when there’s another', () => {
    expect(names('summer trip')).toEqual(['Summer route'])
    expect(names('trip')).toEqual([])
  })

  it('doesn’t guess at short words or numbers', () => {
    expect(names('ema')).toEqual([])
    expect(names('2026-12-27')).toEqual(['2026-12-26']) // the year and month are right
    expect(names('2027')).toEqual([])
  })

  it('counts letters off, up to a limit', () => {
    expect(lettersOff('engine', 'engine', 1)).toBe(0)
    expect(lettersOff('egnine', 'engine', 1)).toBe(1)
    expect(lettersOff('engi', 'engine', 1)).toBe(0)
    expect(lettersOff('garden', 'engine', 2)).toBe(Infinity)
  })
})

describe('a note’s outline', () => {
  it('has its headings as they read, with their lines, how far in from the highest', () => {
    const body = '---\ntitle: x\n# not this\n---\n## Plan for [[People/Emma|Emma]] ^k3f9a\ntext\n#tag\n```\n# code\n~~~\n```\n### **Costs** ##\n## End'
    expect(outlineOf(body)).toEqual([
      { text: 'Plan for Emma', line: 4, depth: 0 },
      { text: 'Costs', line: 11, depth: 1 },
      { text: 'End', line: 12, depth: 0 },
    ])
    expect(outlineOf('no headings')).toEqual([])
  })
})

describe('namesUnder', () => {
  const note = (id: string) => ({ id, title: id.split('/').pop()!, folder: id.includes('/') ? id.slice(0, id.lastIndexOf('/')) : '' })
  const all = { folders: ['Trips', 'Trips/Rail plans', 'Work'], notes: ['Trips/My plan', 'Trips/Rail plans/Berlin', 'Work/Plan B', 'Plan'].map(note) }

  it('finds folders and notes by their own name, anywhere inside, best first', () => {
    const top = namesUnder('', 'plan', all)
    expect(top.folders).toEqual(['Trips/Rail plans'])
    expect(top.notes.map((n) => n.id)).toEqual(['Plan', 'Work/Plan B', 'Trips/My plan'])
    expect(namesUnder('Trips', 'PLAN', all).notes.map((n) => n.id)).toEqual(['Trips/My plan'])
    expect(namesUnder('', ' ', all)).toEqual({ folders: [], notes: [] })
  })
})
