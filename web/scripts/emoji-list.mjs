// Writes src/lib/emoji-list.json, every emoji to pick from (components/IconPick.tsx), by group:
// [group, [[emoji, name, words to find it by], …]]. Run again for a newer Unicode:
//   npm pack emojibase-data && tar xzf emojibase-data-*.tgz && node scripts/emoji-list.mjs package
// The names and words are emojibase-data's (MIT, © Miles Johnson, https://emojibase.dev; src/lib/emoji-list.LICENSE).
import fs from 'node:fs'
import path from 'node:path'

// Newer ones than this would be empty boxes on a phone or computer a few years old.
const NEWEST = 15.1
const GROUPS = { 0: 'Smileys', 1: 'People', 3: 'Animals and nature', 4: 'Food and drink', 5: 'Travel and places', 6: 'Activities', 7: 'Objects', 8: 'Symbols', 9: 'Flags' }

const all = JSON.parse(fs.readFileSync(path.join(process.argv[2], 'en', 'data.json'), 'utf8')).sort((a, b) => a.order - b.order)
const list = Object.entries(GROUPS).map(([group, name]) => [
  name,
  all.filter((e) => e.group === Number(group) && e.version <= NEWEST).map((e) => [e.emoji, e.label, (e.tags ?? []).join(' ')]),
])
fs.writeFileSync(new URL('../src/lib/emoji-list.json', import.meta.url), '[\n' + list.map(([n, es]) => `[${JSON.stringify(n)}, [\n${es.map((e) => JSON.stringify(e)).join(',\n')}\n]]`).join(',\n') + '\n]\n')
console.log(list.map(([n, es]) => `${n} ${es.length}`).join(', '))
