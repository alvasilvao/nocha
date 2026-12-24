// Bare links get a name: on a paste (lib/link-title.ts) and in what's captured or shared (titleLinks).
import { describe, expect, it } from 'vitest'
import { bareUrls, isPrivateLink, linkMarkdown, onlyUrl, slugTitle, titleEdit } from '#/lib/link-title'
import { titleFor, titleLinks } from '#/server/link-titles.server'

const ECONOMIST = 'https://economist.com/britain/2026/12/24/harry-potter-and-the-economists-nightmare'
const none = async () => null
const never = async () => {
  throw new Error('fetched')
}

describe('bareUrls', () => {
  it('finds addresses, without the punctuation after them', () => {
    expect(bareUrls('See https://a.com/x, (https://b.com/y) and https://c.org/Foo_(bar).').map((b) => b.url)).toEqual([
      'https://a.com/x',
      'https://b.com/y',
      'https://c.org/Foo_(bar)',
    ])
  })
  it('not ones in a link, brackets, quotes or code', () => {
    for (const t of ['[x](https://a.com)', '[https://a.com](https://a.com)', '[see https://a.com now](https://a.com)', '<https://a.com>', '`curl https://a.com`', '"https://a.com"'])
      expect(bareUrls(t), t).toEqual([])
  })
})

it('a paste is a link only when it is nothing else', () => {
  expect(onlyUrl(' https://a.com/x?y=1\n')).toBe('https://a.com/x?y=1')
  for (const t of ['see https://a.com', 'https://a.com https://b.com', 'a.com', '']) expect(onlyUrl(t), t).toBeNull()
})

it('nothing in a title becomes markdown or a tag', () => {
  expect(linkMarkdown('[Live] *Big* game | part 2 #shorts', 'https://a.com/Foo_(bar)')).toBe('[(Live) Big game – part 2 shorts](https://a.com/Foo_%28bar%29)')
})

it('names the bare one nearest to where it was pasted, if it is still there', () => {
  const t = 'https://a.com and [x](https://a.com) and https://a.com'
  expect(titleEdit(t, 'https://a.com', 'A', 40)).toEqual({ from: 41, to: 54, insert: '[A](https://a.com)' })
  expect(titleEdit('gone', 'https://a.com', 'A', 0)).toBeNull()
})

it('reads a title off an address that has one', () => {
  expect(slugTitle(ECONOMIST)).toBe('Harry potter and the economists nightmare')
  expect(slugTitle('https://x.se/news/man-arrested-for-attack-84f2a1.html')).toBe('Man arrested for attack')
  for (const u of ['https://a.com/', 'https://a.com/550e8400-e29b-41d4-a716-446655440000', 'https://youtu.be/dQw4w9WgXcQ', 'https://a.com/about-us']) expect(slugTitle(u), u).toBeNull()
})

it('never opens a link that signs in, resets or invites', async () => {
  for (const u of ['https://a.com/reset-password/abc', 'https://a.com/x?token=1', 'https://a.com/invite/9f', 'https://me:pw@a.com/']) {
    expect(isPrivateLink(u), u).toBe(true)
    await titleFor(u, never)
  }
  expect(isPrivateLink('https://a.com/how-to-reset-a-router?page=2')).toBe(false)
})

describe('titleLinks', () => {
  it('makes the title an app shared the link, and fetches nothing', async () => {
    expect(await titleLinks(`Harry Potter and the economist's nightmare ${ECONOMIST} from The Economist`, never)).toBe(
      `[Harry Potter and the economist's nightmare](${ECONOMIST}) from The Economist`,
    )
  })
  it('knows a shared title by the page’s when the address says nothing', async () => {
    expect(await titleLinks('Never Gonna Give You Up\nhttps://youtu.be/dQw4w9WgXcQ', async () => 'Never Gonna Give You Up')).toBe('[Never Gonna Give You Up](https://youtu.be/dQw4w9WgXcQ)')
  })
  it('keeps my own words before a link', async () => {
    expect(await titleLinks('Read this: https://a.com/x and https://b.com', async (u) => (u.includes('a.com') ? 'A page' : null))).toBe('Read this: [A page](https://a.com/x) and https://b.com')
  })
  it('goes by the address when the page fails or is slow', async () => {
    expect(await titleLinks(ECONOMIST, none)).toBe(`[Harry potter and the economists nightmare](${ECONOMIST})`)
    expect(await titleLinks(ECONOMIST, () => new Promise(() => {}), 10)).toBe(`[Harry potter and the economists nightmare](${ECONOMIST})`)
  })
  it('leaves text without bare links as it is', async () => {
    for (const t of ['no links', '[x](https://a.com)']) expect(await titleLinks(t, never)).toBe(t)
  })
})
