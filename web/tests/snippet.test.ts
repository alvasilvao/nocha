import { expect, it } from 'vitest'
import { channelWords } from '#/lib/channel-named'
import { snippetOf } from '#/server/snippet.server'

it('reads as the text does, not as the file is written', () => {
  expect(snippetOf('---\ntags: a\n---\n# Plan\n\nFinish [[Projects/Portfolio|the **page**]] and [[People/Ana]] #garden ~italian\n\n- [x] About page ^k3f9a\n- [ ] Cover\n- ( ) milk\n- one\n> — [[A#^k3f9a|A]]\n\n---\nsnake_case _word_ 5 > 3', []))
    .toBe('Plan Finish the page and Ana #garden ~italian ✓ About page ☐ Cover ☐ milk • one — A snake_case word 5 &gt; 3')
  expect(snippetOf('see [the shop](https://example.com/b) https://www.example.com/a?x=1', [])).toBe('see the shop example.com/a')
})

it('starts around the word found, one that starts with it first; at the opening if it’s only in the title', () => {
  const far = 'filler '.repeat(40)
  expect(snippetOf(`start ${far}the Árt show ${far}`, ['art'])).toMatch(/^….*the <mark>Árt<\/mark> show .*…$/)
  expect(snippetOf(`Opening ${far}`, ['nowhere'])).toMatch(/^Opening filler/)
  expect(snippetOf('# Boat\nblue', ['boat'], 'Boat')).toBe('blue')
})

it('the Journal has its name, not a ~', () => {
  expect([channelWords('journal'), channelWords('football'), channelWords('dm-tutor', 'Tutor')]).toEqual(['Journal', '~football', 'Tutor'])
})
