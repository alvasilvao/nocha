// Pictures and files in the vault (server/attachments.server.ts): saved under a safe, free name in
// the attachments folder, found by name as Obsidian does, served only from inside the vault, and
// shown in posts (markdown.server.ts).
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { cleanFileName, filesChanged, findFile, saveAttachment, servableFile } from '#/server/attachments.server'
import { renderMarkdown } from '#/server/markdown.server'
import { NOTES_DIR } from '#/server/notes.server'

const png = Buffer.from('89504e470d0a1a0a', 'hex')
const at = new Date(2026, 11, 18, 13, 45, 0)

describe('file names', () => {
  it('keeps a real name, safe', () => {
    expect(cleanFileName('../../etc/x [1]#.png', 'image/png', at)).toBe('x 1 .png')
    expect(cleanFileName('.hidden.pdf', 'application/pdf', at)).toBe('hidden.pdf')
    expect(cleanFileName('Report', 'application/pdf', at)).toBe('Report.pdf')
  })

  it('names a pasted picture as Obsidian does', () => {
    expect(cleanFileName('image.png', 'image/png', at)).toBe('Pasted image 20261218134500.png')
    expect(cleanFileName('', 'image/jpeg', at)).toBe('Pasted image 20261218134500.jpg')
    expect(cleanFileName('', '', at)).toBe('Pasted image 20261218134500.bin')
  })
})

describe('saving', () => {
  it('goes in Attachments under a name not taken', () => {
    const a = saveAttachment('photo.png', 'image/png', png, at)
    const b = saveAttachment('photo.png', 'image/png', png, at)
    expect(a.path).toBe('Attachments/photo.png')
    expect(b.path).toBe('Attachments/photo 1.png')
    expect(fs.readFileSync(path.join(NOTES_DIR, 'Attachments', 'photo 1.png'))).toEqual(png)
  })

  it('refuses empty files and notes', () => {
    expect(() => saveAttachment('x.png', 'image/png', Buffer.alloc(0))).toThrow(/empty/)
    expect(() => saveAttachment('x.md', 'text/markdown', png)).toThrow(/note/)
  })
})

describe('finding and serving', () => {
  fs.mkdirSync(path.join(NOTES_DIR, 'Trips'), { recursive: true })
  fs.writeFileSync(path.join(NOTES_DIR, 'Trips', 'map.jpg'), png)
  fs.mkdirSync(path.join(NOTES_DIR, '.obsidian'), { recursive: true })
  fs.writeFileSync(path.join(NOTES_DIR, '.obsidian', 'secret.png'), png)
  fs.writeFileSync(path.join(NOTES_DIR, 'Plain.md'), '# hi')
  filesChanged()

  it('finds a file by name anywhere, or by its path', () => {
    expect(findFile('MAP.jpg')).toBe('Trips/map.jpg')
    expect(findFile('Trips/map.jpg')).toBe('Trips/map.jpg')
    expect(findFile('secret.png')).toBeNull()
    expect(findFile('nope.png')).toBeNull()
  })

  it('serves only files inside the vault, not notes or hidden folders', () => {
    expect(servableFile('Trips/map.jpg')).toBeTruthy()
    expect(servableFile('Plain.md')).toBeNull()
    expect(servableFile('.obsidian/secret.png')).toBeNull()
    expect(servableFile('../outside.png')).toBeNull()
    fs.symlinkSync('/etc/hostname', path.join(NOTES_DIR, 'Trips', 'link.txt'))
    expect(servableFile('Trips/link.txt')).toBeNull()
  })

  it('shows pictures in posts, other files as links, missing ones as such', () => {
    expect(renderMarkdown('![[map.jpg]]')).toContain('<img src="/api/file/Trips/map.jpg"')
    expect(renderMarkdown('See ![[map.jpg|300]] here')).toContain('width="300"')
    expect(renderMarkdown('![](Trips/map.jpg)')).toContain('<img src="/api/file/Trips/map.jpg"')
    saveAttachment('Plan.pdf', 'application/pdf', png, at)
    filesChanged()
    expect(renderMarkdown('[[Plan.pdf]]')).toContain('class="file-link"')
    expect(renderMarkdown('![[gone.png]]')).toContain('file-missing')
    // A note is still a note.
    expect(renderMarkdown('[[Plain]]')).toContain('href="/notes/plain" class="wikilink')
  })
})
