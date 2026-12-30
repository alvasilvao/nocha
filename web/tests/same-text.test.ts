// @vitest-environment happy-dom
// The same markdown reads the same in the editor (live-preview.ts: notes, the Journal) and rendered (markdown.server.ts:
// posts, replies, saved articles, a note quoted in another). A thing drawn in only one of them fails here.
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { livePreview } from '#/components/live-preview'
import { renderMarkdown } from '#/server/markdown.server'

beforeEach(() => void vi.useFakeTimers({ now: new Date(2026, 11, 29, 12), toFake: ['Date'] }))
afterEach(() => void vi.useRealTimers())

const editor = (doc: string) => {
  const el = document.createElement('div')
  new EditorView({ parent: el, state: EditorState.create({ doc, selection: { anchor: doc.length }, extensions: [markdown({ base: markdownLanguage }), livePreview([], () => null)] }) })
  return el
}
const rendered = (md: string) => {
  const el = document.createElement('div')
  el.innerHTML = `<div class="md">${renderMarkdown(md)}</div>`
  return el
}
const looks = (el: Element, of: string) => [...el.querySelectorAll(of)].map((x) => `${x.textContent.trim()} ${[...x.classList].filter((c) => !c.startsWith('cm-')).join(' ')}`)
const both = (md: string, read: (el: Element) => unknown) => {
  const [a, b] = [read(editor(md)), read(rendered(md))]
  expect(b).toEqual(a)
  return a
}

it('a to-do’s details', () => {
  const md = `- [ ] call Ana 📅 2026-12-29 14:00-15:00 🔔 30m
- [ ] pay the *rent* 🔁 every month 📅 2026-12-26
  - [ ] a part of it 📅 2027-01-02
- [x] water 📅 2026-12-26 ✅ 2026-12-28
- not one 📅 2026-12-29`
  expect(both(md, (el) => looks(el, '.todo-chip'))).toEqual([
    '📅 Today 14:00–15:00 todo-chip todo-chip-when',
    '🔔 30 min todo-chip todo-chip-remind',
    '🔁 every month todo-chip todo-chip-repeat',
    '📅 Sat 26 Dec todo-chip todo-chip-when todo-chip-late',
    '📅 Sat todo-chip todo-chip-when',
    '📅 Sat 26 Dec todo-chip todo-chip-when',
    '✓ Yesterday todo-chip todo-chip-done',
  ])
})

it('a to-do’s time before its words is in its day’s chip, not twice', () => {
  const md = '- [ ] 14:00-15:00 call Ana 🔔 30m 📅 2026-12-29\n- [ ] 09:30 later'
  expect(both(md, (el) => looks(el, '.todo-chip, .entry-time'))).toEqual(['🔔 30 min todo-chip todo-chip-remind', '📅 Today 14:00–15:00 todo-chip todo-chip-when', '09:30 entry-time'])
  for (const el of [editor(md), rendered(md)]) expect(el.textContent).not.toContain('14:00-15:00')
})

it('a to-do in progress and a cancelled one', () => {
  const md = '- [/] half 📅 2026-12-29\n- [-] never ❌ 2026-12-29\n1. [/] numbered'
  expect(both(md, (el) => [...el.querySelectorAll('.todo-doing, .todo-cancelled')].map((b) => /todo-\w+/.exec(b.className)![0]))).toEqual(['todo-doing', 'todo-cancelled', 'todo-doing'])
  expect(both(md, (el) => looks(el, '.todo-chip'))).toEqual(['📅 Today todo-chip todo-chip-when', '✕ Today todo-chip todo-chip-cancelled'])
  for (const el of [editor(md), rendered(md)]) expect(el.textContent).not.toMatch(/\[[/-]\]/)
})

it('is “Today” only today, though the text is kept drawn', () => {
  const md = '- [ ] call Ana 📅 2026-12-29'
  expect(renderMarkdown(md)).toContain('📅 Today')
  vi.setSystemTime(new Date(2026, 11, 30, 12))
  expect(renderMarkdown(md)).toContain('📅 Yesterday')
})

it('the time an item starts with', () => {
  const md = '- 08:15 Woke early\n- plain\n  - 9:30 inside\n- [ ] 14:00 a to-do\n- at 10:00 not first\n\n08:15 not an item'
  expect(both(md, (el) => looks(el, '.entry-time'))).toEqual(['08:15 entry-time', '9:30 entry-time', '14:00 entry-time'])
})

it('headings, by their level', () => {
  const md = '# One\n\n## Two\n\n### Three\n\n#### Four\n\n##### Five\n\n###### Six\n\nend'
  const level = (el: Element) => [...el.querySelectorAll('h1, h2, h3, h4, h5, h6, .cm-line[class*="cm-h"]')].map((h) => `${/\d/.exec(h.tagName + h.className)![0]} ${h.textContent}`)
  expect(both(md, level)).toEqual(['1 One', '2 Two', '3 Three', '4 Four', '5 Five', '6 Six'])
})

it('how far in each item is', () => {
  const md = '- a\n  - b\n    1. c\n- d\n\n1. e\n   more of e\n   - f\n- [ ] g\n    - [ ] h\n\nend'
  const steps = (el: Element) =>
    el.querySelector('.md')
      ? [...el.querySelectorAll('li')].map((li) => {
          let n = 0
          for (let p: Element | null = li; p; p = p.parentElement) if (p.matches('ul, ol')) n++
          return `${li.firstChild!.nodeName === 'INPUT' ? li.childNodes[1].textContent!.trim() : (li.firstChild!.textContent ?? '').trim()} ${n}`
        })
      : [...el.querySelectorAll<HTMLElement>('.cm-item-line')]
          .filter((l) => !l.textContent.includes('more'))
          .map((l) => `${/[a-h]$/.exec(l.textContent.trim())![0]} ${/--steps: (\d)/.exec(l.getAttribute('style')!)![1]}`)
  expect(steps(editor(md))).toEqual(['a 1', 'b 2', 'c 3', 'd 1', 'e 1', 'f 2', 'g 1', 'h 2'])
  expect(steps(rendered(md)).map((x) => x.replace('\nmore of e', ''))).toEqual(steps(editor(md)))
})

it('what’s ticked', () => {
  const md = '- [x] milk ✅ 2026-12-29\n- [ ] bread\n- (x) eggs\n- ( ) tea\n\nend'
  const ticked = (el: Element) => [...el.querySelectorAll('.cm-task-line-done, .done')].map((x) => x.textContent.replace(/^✓/, '').trim())
  expect(both(md, ticked)).toEqual(['milk ✓ Today', 'eggs'])
})
