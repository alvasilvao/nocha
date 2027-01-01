import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { sizeText } from '#/lib/bytes'
import { NOTES_DIR, refresh } from '#/server/notes.server'
import { ROOT } from '#/server/paths.server'
import { stats } from '#/server/stats.server'

const put = (root: string, rel: string, text: string) => {
  const file = path.join(root, rel)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text)
}

describe('stats', () => {
  it('counts notes apart from pictures, the trash and hidden files', async () => {
    put(NOTES_DIR, 'A.md', '#idea\n- [ ] one\n- [x] two\n')
    put(NOTES_DIR, 'Sub/B.md', 'hello')
    put(NOTES_DIR, 'Attachments/x.png', '1234567')
    put(NOTES_DIR, '.trash/Old.md', 'gone')
    put(NOTES_DIR, '.obsidian/app.json', '{}')
    refresh({ force: true })
    const { notes } = await stats()
    expect(notes).toMatchObject({
      count: 2,
      bytes: 26 + 5,
      tags: 1,
      todos: { open: 1, done: 1 },
      attachments: { files: 1, bytes: 7 },
      trash: { files: 1, bytes: 4 },
      hidden: { files: 1, bytes: 2 },
    })
  })

  it('puts each file of the data folder in one part, and follows no links', async () => {
    put(ROOT, 'state/pi-sessions/x/s.jsonl', 'x'.repeat(300))
    put(ROOT, 'state/claude-projects/x/s.jsonl', 'x'.repeat(200))
    put(ROOT, 'logs/a.jsonl', 'x'.repeat(30))
    put(ROOT, 'state/runs/a.jsonl', 'x'.repeat(10))
    fs.symlinkSync(NOTES_DIR, path.join(ROOT, 'logs', 'link'))
    const { data } = await stats()
    const of = (name: string) => data.find((p) => p.name === name)
    expect(of('Conversations')).toMatchObject({ files: 2, bytes: 500 })
    expect(of('Run logs')).toMatchObject({ files: 2, bytes: 40 })
    expect(of('Database')!.bytes).toBeGreaterThan(0)
    expect(of('Backups')).toBeUndefined()
    expect(data.at(-1)!.name).toBe('Everything else')
  })

  it('says sizes as people read them', () => {
    expect([0, 812, 1000, 3482, 10_200, 110_100_480, 1_073_741_824].map(sizeText)).toEqual(['0 B', '812 B', '1.0 KB', '3.4 KB', '10 KB', '105 MB', '1.0 GB'])
  })
})
