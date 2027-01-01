// A person's, place's, organization's or topic's page keeps its old name as an alias when renamed (page-aliases.server.ts).
import { describe, expect, it } from 'vitest'
import { renameNote } from '#/server/notes.server'
import { addAlias, keepOldNameAsAlias } from '#/server/page-aliases.server'
import { read, vault } from './helpers'

const rename = (from: string, to: string) => {
  renameNote(from, to)
  keepOldNameAsAlias(from, to)
}

describe('addAlias', () => {
  it('adds frontmatter, or the aliases line, or to the list as the note writes it', () => {
    expect(addAlias('Text', 'Katherine')).toBe('---\naliases: [Katherine]\n---\nText')
    expect(addAlias('---\ntags: [a]\n---\nText', 'Katherine')).toBe('---\ntags: [a]\naliases: [Katherine]\n---\nText')
    expect(addAlias('---\naliases: [Kate]\n---\nText', 'Katherine')).toBe('---\naliases: [Kate, Katherine]\n---\nText')
    expect(addAlias('---\naliases: Kate\n---\nT', 'Katherine')).toBe('---\naliases: [Kate, Katherine]\n---\nT')
    expect(addAlias('---\naliases:\n  - Kate\ntags: x\n---\nT', 'Katherine')).toBe('---\naliases:\n  - Kate\n  - Katherine\ntags: x\n---\nT')
    expect(addAlias('---\naliases: []\n---\nT', 'Ana, B')).toBe('---\naliases: ["Ana, B"]\n---\nT')
  })

  it('leaves the note as it is when the name is there already, in any case', () => {
    for (const body of ['---\naliases: [katherine]\n---\nT', '---\naliases: "Katherine"\n---\nT', '---\naliases:\n  - Katherine\n---\nT'])
      expect(addAlias(body, 'Katherine')).toBe(body)
  })
})

describe('renaming a page', () => {
  it('in People/, Places/, Organizations/ or Topics/ keeps the old name as an alias; links follow', () => {
    vault({ 'People/Katherine': 'My yoga teacher\n\n## Mentions\n- x', 'Daily/2026-12-15': 'with [[People/Katherine|Katherine]]' })
    rename('People/Katherine', 'People/Catherine')
    expect(read('People/Catherine')).toBe('---\naliases: [Katherine]\n---\nMy yoga teacher\n\n## Mentions\n- x')
    expect(read('Daily/2026-12-15')).toBe('with [[Catherine|Katherine]]')
  })

  it('keeps the previous name of a renamed organization', () => {
    vault({ 'Organizations/United': 'Football club' })
    rename('Organizations/United', 'Organizations/United FC')
    expect(read('Organizations/United FC')).toContain('aliases: [United]')
  })

  it('not elsewhere, and not for a change of case', () => {
    vault({ 'Ideas/Old': 'x', 'Places/riverside': 'y' })
    rename('Ideas/Old', 'Ideas/New')
    expect(read('Ideas/New')).toBe('x')
    rename('Places/riverside', 'Places/Riverside')
    expect(read('Places/Riverside')).toBe('y')
  })
})
