import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  Conflict,
  NOTES_DIR,
  checkFolder,
  checkTitle,
  createNote,
  excerpt,
  fileOf,
  hashOf,
  insertUnderHeading,
  refresh,
  renameFolder,
  renameNote,
  resolve,
  saveNote,
  searchNotes,
  trashNote,
} from '#/server/notes.server'
import { noteSlug, resolveNote } from '#/lib/note-links'
import { splitFrontmatter } from '#/lib/tags'
import { read, vault } from './helpers'

describe('paths', () => {
  it('maps a note id to its file inside the folder', () => {
    expect(fileOf('Daily/2026-12-13')).toBe(path.join(NOTES_DIR, 'Daily', '2026-12-13.md'))
  })

  it.each(['', '../x', 'a/../../x', 'a//b', '.trash/x', 'Inbox/.hidden', 'a\\b'])(
    'refuses %j',
    (id) => expect(() => fileOf(id)).toThrow(),
  )

  it.each(['a:b', 'a#b', 'a|b', 'x[1]'])('makes no note named %j', (id) => expect(() => createNote(id, '')).toThrow())

  it('checks titles and folders', () => {
    expect(checkTitle('  Tour de France 2027 ')).toBe('Tour de France 2027')
    expect(() => checkTitle('   ')).toThrow()
    expect(() => checkTitle('a/b')).toThrow()
    expect(() => checkTitle('.dot')).toThrow()
    expect(checkFolder('/Projects/Nocha/')).toBe('Projects/Nocha')
    expect(checkFolder('')).toBe('')
    expect(() => checkFolder('Projects/a?b')).toThrow()
  })

  it('slugs ids for URLs', () => {
    expect(noteSlug('Inbox/Shopping list')).toBe('inbox/shopping-list')
    expect(noteSlug('Tour  de France')).toBe('tour-de-france')
  })
})

describe('resolving [[links]]', () => {
  const ids = ['Note', 'Projects/Note', 'Projects/Nocha/Plan', 'Archive/Plan', 'Daily/2026-12-13', 'MyNote']

  it('follows Obsidian: by name, any case, shortest path, folder as a path suffix', () => {
    vault(Object.fromEntries(ids.map((id) => [id, ''])))
    expect(resolve('note')?.id).toBe('Note')
    expect(resolve('Note.md')?.id).toBe('Note')
    expect(resolve('plan')?.id).toBe('Archive/Plan') // same name twice: the shorter path
    expect(resolve('Nocha/Plan')?.id).toBe('Projects/Nocha/Plan')
    expect(resolve('2026-12-13')?.id).toBe('Daily/2026-12-13')
    expect(resolve('/Projects/Note')?.id).toBe('Projects/Note')
    expect(resolve('ote')).toBeUndefined() // not a partial name
    expect(resolve('Missing')).toBeUndefined()
    expect(resolve('')).toBeUndefined()
  })

  it('gives the same answer on the page as on the server', () => {
    vault(Object.fromEntries(ids.map((id) => [id, ''])))
    const refs = [...refresh().values()].map(({ id, title, folder }) => ({ id, title, folder }))
    for (const t of ['note', 'NOTE.md', 'plan', 'Nocha/Plan', 'Projects/Note', '2026-12-13', 'ote', 'nope'])
      expect(resolveNote(t, refs)?.id, t).toBe(resolve(t)?.id)
  })
})

describe('text', () => {
  it('splits off frontmatter', () => {
    expect(splitFrontmatter('---\ntags: [a]\n---\n# Hi\n')).toEqual({ frontmatter: 'tags: [a]', content: '# Hi\n' })
    expect(splitFrontmatter('# Hi\n---\nx\n---\n').frontmatter).toBeNull()
  })

  it('makes a one-line excerpt without markdown', () => {
    expect(excerpt('---\na: 1\n---\n# Title\n\n- [ ] call [[Bank|the bank]] about **it**\n')).toBe('call the bank about it')
    expect(excerpt('```\ncode\n```\n> quoted [link](http://x)')).toBe('quoted link')
    expect(excerpt('*italic*, `code`, a [[Trips|note link]]')).toBe('italic, code, a note link')
    expect(excerpt('# only a heading\n')).toBe('')
  })
})

describe('insertUnderHeading', () => {
  it('adds at the end of the section, before the next heading', () => {
    const body = '# Day\n## To do\n- [ ] a\n\n## Log\n- 09:00 up\n'
    expect(insertUnderHeading(body, 'To do', '- [ ] b')).toBe('# Day\n## To do\n- [ ] a\n- [ ] b\n\n## Log\n- 09:00 up\n')
  })

  it('keeps ### subsections inside the section', () => {
    const body = '## To do\n- [ ] a\n### Later\n- [ ] c\n## Log\n'
    expect(insertUnderHeading(body, 'To do', '- [ ] b')).toBe('## To do\n- [ ] a\n### Later\n- [ ] c\n- [ ] b\n## Log\n')
  })

  it('goes above an empty "-" placeholder', () => {
    expect(insertUnderHeading('## To do\n-\n', 'to do', '- [ ] b')).toBe('## To do\n- [ ] b\n-\n')
  })

  it('appends, or makes the heading with create, when the section is missing', () => {
    expect(insertUnderHeading('text', 'To do', '- [ ] b')).toBe('text\n- [ ] b\n')
    expect(insertUnderHeading('text\n\n', 'To do', '- [ ] b', { create: true })).toBe('text\n\n## To do\n- [ ] b\n')
    expect(insertUnderHeading('', 'To do', '- [ ] b', { create: true })).toBe('## To do\n- [ ] b\n')
  })

  it('takes the heading as text, not as a pattern', () => {
    expect(insertUnderHeading('## Q&A (work)\n- a\n', 'Q&A (work)', '- b')).toBe('## Q&A (work)\n- a\n- b\n')
    expect(insertUnderHeading('## Notes\n- a\n', '.*', '- b', { create: true })).toBe('## Notes\n- a\n\n## .*\n- b\n')
  })
})

describe('safe writes', () => {
  it('saves only over the version the edit started from', () => {
    vault({ A: 'one' })
    const h = saveNote('A', 'two', hashOf('one'))
    expect(read('A')).toBe('two')
    expect(h).toEqual({ hash: hashOf('two'), body: 'two' })
    expect(() => saveNote('A', 'three', hashOf('one'))).toThrow(Conflict)
    expect(read('A')).toBe('two')
  })

  it('takes a save of the text the file already holds, whatever version it started from', () => {
    vault({ A: 'one\n' })
    saveNote('A', 'one\ntwo\n', hashOf('one\n'))
    // The same edit again from the old version (a second save that was waiting): not a conflict.
    expect(saveNote('A', 'one\ntwo\n', hashOf('one\n'))).toEqual({ hash: hashOf('one\ntwo\n'), body: 'one\ntwo\n' })
  })

  it('merges an edit with a change made elsewhere to other lines', () => {
    const base = '- [ ] pack\n- [ ] bottles\n\n- 14:23 on the plane\n'
    vault({ D: base })
    saveNote('D', base.replace('[ ] pack', '[x] pack'), hashOf(base)) // another device
    const r = saveNote('D', base + '- 18:14 offline thought\n', hashOf(base), base)
    expect(r.body).toBe('- [x] pack\n- [ ] bottles\n\n- 14:23 on the plane\n- 18:14 offline thought\n')
    expect(read('D')).toBe(r.body)
  })

  it('still asks when both changed the same line, and when the old text is not known', () => {
    const base = '- [ ] pack\n'
    vault({ D: base })
    saveNote('D', '- [x] pack\n', hashOf(base))
    expect(() => saveNote('D', '- [ ] pack bags\n', hashOf(base), base)).toThrow(Conflict)
    try {
      saveNote('D', '- [ ] pack bags\n', hashOf(base), base)
    } catch (e) {
      expect(e).toMatchObject({ why: 'clash', clash: { base: ['- [ ] pack'], mine: ['- [ ] pack bags'], theirs: ['- [x] pack'] } })
    }
    expect(() => saveNote('D', base + '- more\n', hashOf(base))).toThrow(Conflict)
    expect(() => saveNote('D', base + '- more\n', hashOf(base), 'not the base')).toThrow(Conflict)
    expect(read('D')).toBe('- [x] pack\n')
  })

  it('refuses to save a note that is gone', () => {
    vault({})
    expect(() => saveNote('Gone', 'x', hashOf(''))).toThrow(Conflict)
    expect(read('Gone')).toBeNull()
  })

  it('refuses to create a note whose name exists in another case', () => {
    vault({ 'Inbox/Ideas': 'x' })
    expect(() => createNote('Inbox/ideas', 'y')).toThrow(Conflict)
    expect(read('Inbox/Ideas')).toBe('x')
  })

  it('leaves no temp files behind', () => {
    vault({ A: 'one' })
    saveNote('A', 'two', hashOf('one'))
    expect(fs.readdirSync(NOTES_DIR)).toEqual(['A.md'])
  })
})

describe('renameNote', () => {
  it('moves the note and updates every kind of link to it', () => {
    vault({
      'Old name': 'self: [[Old name#Top]]',
      B: [
        '[[Old name]] and [[old name|alias]] and [[Old name#Part|both]]',
        '![[Old name]] embedded',
        '[md](Old%20name.md) and [md2](Old%20name.md#Some%20part)',
        '[[Old name 2]] stays, [web](https://example.com/Old%20name.md) stays',
      ].join('\n'),
      C: 'no links',
    })
    const changed = renameNote('Old name', 'Projects/New name')
    expect(changed).toBe(2) // B and the note itself
    expect(read('Old name')).toBeNull()
    expect(read('Projects/New name')).toBe('self: [[New name#Top]]')
    expect(read('B')).toBe([
      '[[New name]] and [[New name|alias]] and [[New name#Part|both]]',
      '![[New name]] embedded',
      '[md](New%20name.md) and [md2](New%20name.md#Some%20part)',
      '[[Old name 2]] stays, [web](https://example.com/Old%20name.md) stays',
    ].join('\n'))
    expect(read('C')).toBe('no links')
  })

  it('writes the path when the new name is shared with a note higher up', () => {
    vault({ Plan: '', 'Work/Draft': '', B: 'see [[Draft]]' })
    renameNote('Work/Draft', 'Work/Plan')
    expect(read('B')).toBe('see [[Work/Plan]]')
    expect(resolve('Work/Plan')?.id).toBe('Work/Plan')
  })

  it('does not touch links to another note with the same name', () => {
    vault({ Plan: '', 'Work/Plan': '', B: '[[Plan]] and [[Work/Plan]]' })
    renameNote('Work/Plan', 'Work/Roadmap')
    expect(read('B')).toBe('[[Plan]] and [[Roadmap]]')
  })

  it('renames by case alone', () => {
    vault({ todo: '', B: '[[todo]]' })
    renameNote('todo', 'Todo')
    expect(read('B')).toBe('[[Todo]]')
  })

  it('refuses to overwrite another note', () => {
    vault({ A: 'a', B: 'b' })
    expect(() => renameNote('A', 'B')).toThrow(Conflict)
    expect(read('A')).toBe('a')
    expect(read('B')).toBe('b')
  })

  it('refuses to overwrite a note whose name differs only in case', () => {
    vault({ Plan: 'the plan', plan: 'another', Draft: 'c', 'Work/A': 'a', 'work/B': 'b' })
    expect(() => renameNote('plan', 'Plan')).toThrow(Conflict)
    expect(() => renameNote('Draft', 'PLAN')).toThrow(Conflict)
    expect(() => renameFolder('work', 'Work')).toThrow(Conflict)
    expect([read('Plan'), read('plan'), read('Draft'), read('Work/A'), read('work/B')]).toEqual(['the plan', 'another', 'c', 'a', 'b'])
  })

  it('leaves links in code alone (note and folder renames)', () => {
    vault({ 'W/Old': '', B: '[[W/Old]] `[[W/Old]]`' })
    renameFolder('W', 'X')
    expect(read('B')).toBe('[[X/Old]] `[[W/Old]]`')

    vault({ Old: '', B: '[[Old]]\n`[[Old]]`\n```\n[[Old]]\n```' })
    renameNote('Old', 'New')
    expect(read('B')).toBe('[[New]]\n`[[Old]]`\n```\n[[Old]]\n```')
  })
})

describe('folders and trash', () => {
  it('renames a folder and the [[links]] written with its path', () => {
    vault({ 'Work/A': '', 'Work/Sub/B': '', C: '[[Work/A]], [[work/Sub/B|b]], [[A]]' })
    expect(renameFolder('Work', 'Jobs')).toBe(1)
    expect(read('Jobs/A')).toBe('')
    expect(read('Jobs/Sub/B')).toBe('')
    expect(read('C')).toBe('[[Jobs/A]], [[Jobs/Sub/B|b]], [[A]]')
  })

  it('renames a folder and the [text](links) written with its path, pictures too', () => {
    vault({
      'My work/A note': '',
      B: [
        '[n](My%20work/A%20note.md), [h](my%20work/A%20note.md#Some%20part), ![p](My%20work/photo.png)',
        '[by name](A%20note.md), [web](https://example.com/My%20work/A.md), [other](My%20workshop/A.md)',
        '`[code](My%20work/A%20note.md)`',
      ].join('\n'),
      Picture: '![p](My%20work/photo.png)',
    })
    expect(renameFolder('My work', 'Jobs (old)')).toBe(2)
    expect(read('B')).toBe([
      '[n](Jobs%20%28old%29/A%20note.md), [h](Jobs%20%28old%29/A%20note.md#Some%20part), ![p](Jobs%20%28old%29/photo.png)',
      '[by name](A%20note.md), [web](https://example.com/My%20work/A.md), [other](My%20workshop/A.md)',
      '`[code](My%20work/A%20note.md)`',
    ].join('\n'))
    expect(read('Picture')).toBe('![p](Jobs%20%28old%29/photo.png)')
    // Still a link to it: it's in its backlinks, and a rename after this one finds it too.
    expect(renameNote('Jobs (old)/A note', 'Jobs (old)/Trip (2026)')).toBe(1)
    expect(read('B')).toContain('[n](Trip%20%282026%29.md), [h](Trip%20%282026%29.md#Some%20part)')
  })

  it('updates a link written with the end of a path through the folder, only if it would break', () => {
    vault({ 'Parent/Old/Note': '', 'Parent/X/Other': '', C: '[[Old/Note#H|n]] [[X/Other]] [[Note]]' })
    renameFolder('Parent/Old', 'Parent/New')
    expect(read('C')).toBe('[[Parent/New/Note#H|n]] [[X/Other]] [[Note]]')
    // Moving the parent: [[New/Note]] and [[X/Other]] still find their notes, so they stay.
    vault({ 'Parent/New/Note': '', 'Parent/X/Other': '', C: '[[New/Note]] [[X/Other]]' })
    expect(renameFolder('Parent', 'Top')).toBe(0)
    expect(read('C')).toBe('[[New/Note]] [[X/Other]]')
  })

  it('refuses to move a folder into itself', () => {
    vault({ 'Work/A': '' })
    expect(() => renameFolder('Work', 'Work/Inner')).toThrow()
    expect(read('Work/A')).toBe('')
  })

  it('moves deleted notes to .trash without overwriting earlier ones', () => {
    vault({ 'Inbox/X': 'first' })
    trashNote('Inbox/X')
    vault({ 'Inbox/X': 'second' })
    // vault() empties the folder, .trash included: put the first one back to test numbering.
    fs.mkdirSync(path.join(NOTES_DIR, '.trash'))
    fs.writeFileSync(path.join(NOTES_DIR, '.trash', 'Inbox ∕ X.md'), 'first')
    trashNote('Inbox/X')
    expect(read('Inbox/X')).toBeNull()
    expect(fs.readFileSync(path.join(NOTES_DIR, '.trash', 'Inbox ∕ X 2.md'), 'utf8')).toBe('second')
    expect(resolve('X')).toBeUndefined()
  })
})

describe('searchNotes', () => {
  it('needs every word, ignores accents, ranks title matches first', () => {
    vault({
      'Café list': 'places',
      'Trips/Paris': 'a café near the river, café again',
      Other: 'café only',
      'Daily/2026-12-13': 'café in a daily note', // found as a message, not as a note
    })
    expect(searchNotes('cafe').map((h) => h.id)).toEqual(['Café list', 'Trips/Paris', 'Other'])
    expect(searchNotes('cafe river').map((h) => h.id)).toEqual(['Trips/Paris'])
    expect(searchNotes('caf riv').map((h) => h.id)).toEqual(['Trips/Paris']) // word starts
    expect(searchNotes('   ')).toEqual([])
  })

  it('marks matches in an escaped snippet', () => {
    vault({ A: 'x <b> & "Nocha" plan' })
    expect(searchNotes('plan')[0].snippet).toBe('x &lt;b&gt; &amp; &quot;Nocha&quot; <mark>plan</mark>')
  })
})

describe('watching', () => {
  const replace = (id: string, body: string) => {
    // As bin/note and editors save: a temp file, then a rename over the note.
    const file = fileOf(id)
    fs.writeFileSync(file + '.tmp', body)
    fs.renameSync(file + '.tmp', file)
  }
  const settle = () => new Promise((r) => setTimeout(r, 150))

  it('sees every outside save of a note, also after it was replaced by a rename', async () => {
    vault({ 'Daily/2026-12-16': 'one\n' })
    refresh({ force: true })
    for (const body of ['two\n', 'three\n', 'four\n']) {
      replace('Daily/2026-12-16', body)
      await settle()
      expect(refresh().get('Daily/2026-12-16')?.hash).toBe(hashOf(body))
    }
  })

  it('sees a note added in a folder made after the server started', async () => {
    refresh({ force: true })
    fs.mkdirSync(path.join(NOTES_DIR, 'Later'), { recursive: true })
    await new Promise((r) => setTimeout(r, 600)) // the walk after a change, which watches the new folder
    fs.writeFileSync(fileOf('Later/x'), 'x\n')
    await settle()
    expect(refresh().get('Later/x')?.hash).toBe(hashOf('x\n'))
    fs.appendFileSync(fileOf('Later/x'), 'y\n')
    await settle()
    expect(refresh().get('Later/x')?.hash).toBe(hashOf('x\ny\n'))
  })
})

describe('links in the vault', () => {
  // Outside the vault: what a link made by a job's run could point at.
  const outside = () => {
    const dir = fs.mkdtempSync(path.join(path.dirname(NOTES_DIR), 'outside-'))
    fs.writeFileSync(path.join(dir, 'secret.md'), 'mine\n')
    return dir
  }

  it('never writes or reads through a note that is a link', async () => {
    const { appendNote, readNoteFile } = await import('#/server/notes.server')
    const dir = outside()
    fs.symlinkSync(path.join(dir, 'secret.md'), path.join(NOTES_DIR, 'Linked.md'))
    expect(() => appendNote('Linked', 'more')).toThrow(/is a link/)
    expect(() => readNoteFile('Linked')).toThrow(/is a link/)
    expect(() => renameNote('Linked', 'Moved')).toThrow() // not even listed: links are skipped
    expect(fs.readFileSync(path.join(dir, 'secret.md'), 'utf8')).toBe('mine\n')
    fs.rmSync(path.join(NOTES_DIR, 'Linked.md'))
  })

  it('never writes into a folder that links out of the vault', () => {
    const dir = outside()
    fs.symlinkSync(dir, path.join(NOTES_DIR, 'Out'))
    expect(() => createNote('Out/New', 'x')).toThrow(/links out of the notes folder/)
    expect(() => createNote('Out/Deeper/New', 'x')).toThrow(/links out of the notes folder/)
    expect(fs.existsSync(path.join(dir, 'New.md'))).toBe(false)
    fs.rmSync(path.join(NOTES_DIR, 'Out'))
  })

  it('keeps internal space files private even through a folder alias', async () => {
    const { servableFile } = await import('#/server/attachments.server')
    const data = path.join(NOTES_DIR, '.nocha')
    fs.mkdirSync(data, { recursive: true })
    fs.writeFileSync(path.join(data, 'key.txt'), 'secret')
    fs.symlinkSync(data, path.join(NOTES_DIR, 'Alias'))
    try {
      expect(() => fileOf('.nocha/Secret')).toThrow()
      expect(() => createNote('Alias/New', 'x')).toThrow(/private/)
      expect(servableFile('Alias/key.txt')).toBeNull()
      expect(servableFile('.nocha/key.txt')).toBeNull()
      expect(fs.existsSync(path.join(data, 'New.md'))).toBe(false)
    } finally {
      fs.unlinkSync(path.join(NOTES_DIR, 'Alias'))
      fs.rmSync(data, { recursive: true })
    }
  })

  it('still writes a folder that links inside the vault', () => {
    fs.mkdirSync(path.join(NOTES_DIR, 'Real'), { recursive: true })
    fs.symlinkSync(path.join(NOTES_DIR, 'Real'), path.join(NOTES_DIR, 'Alias'))
    expect(() => createNote('Alias/Fine', 'x')).not.toThrow()
    expect(fs.readFileSync(path.join(NOTES_DIR, 'Real', 'Fine.md'), 'utf8')).toContain('x')
    fs.rmSync(path.join(NOTES_DIR, 'Alias'))
  })
})
