// What Android shares to Nocha (lib/share.ts), and a shared link on Read later (server/later.server.ts).
import { describe, expect, it } from 'vitest'
import { lengthNote, readShareAddress, readShared, readTyped } from '#/lib/share'
import { db } from '#/server/db.server'
import { saveLink, setArchived } from '#/server/later.server'

const url = 'https://example.com/a?b=1&c=2'

describe('readShared', () => {
  it('takes an address, alone or with its title, as a link', () => {
    expect(readShared({ text: url }).link).toEqual({ url, title: '' })
    expect(readShared({ url }).link).toEqual({ url, title: '' })
    expect(readShared({ title: 'A page', text: url })).toEqual({ text: `A page\n${url}`, link: { url, title: 'A page' } })
    expect(readShared({ title: 'A page', text: `A page ${url}` }).link).toEqual({ url, title: 'A page' })
  })

  it('takes anything more as text, keeping it all', () => {
    expect(readShared({ text: 'buy milk' })).toEqual({ text: 'buy milk', link: null })
    expect(readShared({ text: `read this ${url}` })).toEqual({ text: `read this ${url}`, link: null })
    expect(readShared({ text: `${url} https://example.org` }).link).toBeNull()
    expect(readShared({ text: 'javascript:alert(1)' }).link).toBeNull()
  })
})

describe('readShareAddress', () => {
  it('keeps a browser selection with its source as a text capture, even when the passage is a URL', () => {
    for (const selection of ['a & b + c = 100% #tag\nñ 🎉', url]) {
      const params = new URLSearchParams({ selection, url })
      expect(readShareAddress(`https://nocha.test/share#${params}`)).toEqual({ text: `${selection}\n${url}`, link: null })
    }
  })

  it('keeps the full Safari source on the second line of an encoded Shortcut text block', () => {
    const source = 'https://example.org/a/long/article/path/with/details?next=%2Fread&tag=a+b#section-2'
    const text = `A passage with & and + signs.\n${source}`
    expect(readShareAddress(`https://nocha.test/share#text=${encodeURIComponent(text)}`)).toEqual({ text, link: null })
  })

  it('reads what’s after the #, or after a ?', () => {
    const text = 'a & b + c = 100% #tag\nñ 🎉'
    for (const mark of ['#', '?']) expect(readShareAddress(`https://nocha.test/share${mark}text=${encodeURIComponent(text)}`).text).toBe(text)
    expect(readShareAddress(`https://nocha.test/share#title=A%20page&url=${encodeURIComponent(url)}`).link).toEqual({ url, title: 'A page' })
    expect(readShareAddress('https://nocha.test/share').text).toBe('')
  })
})

describe('lengthNote', () => {
  it('says how long a long text is, and when some of it won’t be saved', () => {
    expect(lengthNote('a'.repeat(1000))).toBeNull()
    expect(lengthNote('a'.repeat(12_400))).toBe('12,400 characters')
    expect(lengthNote('a'.repeat(100_001))).toBe('100,001 characters: only the first 100,000 will be saved')
  })
})

describe('readTyped', () => {
  it('finds the address, with or without https://', () => {
    expect(readTyped(` ${url} `)).toBe(url)
    expect(readTyped(`A page ${url}`)).toBe(url)
    expect(readTyped('Https://example.com/A')).toBe('https://example.com/A')
    expect(readTyped('example.com/a?b=1')).toBe('https://example.com/a?b=1')
    expect(readTyped('http://localhost:3000/a')).toBe('http://localhost:3000/a')
  })

  it('refuses what isn’t one address', () => {
    for (const t of ['', 'milk', 'buy milk', '3.14', 'me@example.com', 'mailto:me@example.com', 'javascript:alert(1)', `${url} https://example.org`])
      expect(readTyped(t)).toBeNull()
  })
})

describe('saveLink', () => {
  const rows = () => db.prepare("SELECT * FROM saved WHERE url = ?").all(url) as { id: number; channel_id: string | null; title: string; archived_at: number | null }[]

  it('puts a link with no message on Read later, once, and brings it back', () => {
    const id = saveLink(url, 'A page', async () => null, async () => null)
    expect(rows()).toMatchObject([{ id, channel_id: null, title: 'A page' }])
    setArchived(id, true)
    expect(saveLink(url, '', async () => null, async () => null)).toBe(id)
    expect(rows()).toMatchObject([{ id, title: 'A page', archived_at: null }])
  })

  it('stores the full address passed by the iPhone shortcut', () => {
    const original = 'https://example.org/article?next=%2Fread%3Fa%3D1&tag=a+b&tag=c%20d#section-2'
    const { link } = readShareAddress(`https://nocha.test/share#text=${encodeURIComponent(original)}`)
    expect(link?.url).toBe(original)
    const id = saveLink(link!.url, link!.title, async () => null, async () => null, { inNote: true })
    expect(db.prepare('SELECT url FROM saved WHERE id = ?').get(id)).toEqual({ url: original })
  })

  it('takes only web addresses', () => {
    expect(() => saveLink('javascript:alert(1)', '')).toThrow(/web address/)
  })
})
