// Nocha has its own look for what a browser would draw its own way. This reads the page's source and
// fails on the browser's in its place, naming the file and line.
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, test } from 'vitest'

const SRC = path.resolve(import.meta.dirname, '../src')

type Rule = {
  /** What to do instead: the failure says it. */
  use: string
  find: RegExp
  /** Files where it's meant, with why. */
  except?: string[]
}

const RULES: Record<string, Rule> = {
  'browser dropdown': { use: 'Select from components/ui/select', find: /<select\b|<datalist\b/ },
  'own errorText': { use: 'errorText from lib/errors: it says when Nocha can’t be reached', find: /(const|function) errorText\b/, except: ['lib/errors.ts'] },
  'browser box': { use: 'askConfirm or askText from components/Ask', find: /\bwindow\.(confirm|prompt|alert)\(|(?<![\w.])(confirm|alert)\(/ },
  'browser date or time picker': {
    use: 'DateField, DatePopover or TimeField from components/ui/date-time',
    find: /type=["'](date|time|datetime-local|month|week)["']/,
    // Each keeps the phone's own picker on a finger's device (hooks/use-touch.ts).
    except: ['components/ui/date-time.tsx', 'components/MessageMenu.tsx', 'components/TodoEditor.tsx'],
  },
  'raw colour': {
    use: 'text-destructive, text-success, text-warning-text, or another of the palette’s colours',
    find: /\b(text|bg|border|ring|fill|stroke)-(red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone)-\d{2,3}\b/,
    except: [
      // The calendar's colours tell its kinds of thing apart.
      'lib/calendar.ts',
      'components/calendar/items.tsx',
      'components/calendar/TimeGrid.tsx',
      // Obsidian's own purple, on a vault.
      'components/NotesPicker.tsx',
    ],
  },
  // A box with a border and padding, written out: a field, unless it says it's a button or holds one.
  'hand-made text field': {
    use: 'the field class (styles.css), with the size and padding it needs',
    find: /^(?!.*(\bfield\b|hover:|focus-within|rounded-full)).*\brounded-(md|lg) border bg-(background|card|transparent)\b.*\bpx-/,
  },
}

const broken = (rule: Rule, file: string, text: string) =>
  rule.except?.includes(file) ? [] : text.split('\n').flatMap((line, i) => (!/^\s*(\/\/|\/?\*)/.test(line) && rule.find.test(line) ? [`${file}:${i + 1}: ${line.trim()}`] : []))

const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .filter((f) => /\.tsx?$/.test(f) && !f.startsWith('server') && !f.startsWith('functions'))
  .map((f) => ({ name: f.split(path.sep).join('/'), text: readFileSync(path.join(SRC, f), 'utf8') }))

describe('the page keeps to Nocha’s look', () => {
  for (const [name, rule] of Object.entries(RULES))
    test(`no ${name}`, () => {
      const found = files.flatMap((f) => broken(rule, f.name, f.text))
      expect(found, `Use ${rule.use}:\n${found.join('\n')}`).toEqual([])
    })

  // A check switched off can hide a bug: the next reader has to know why it's safe there.
  test('no lint exception without its reason', () => {
    const bare = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
      .filter((f) => /\.tsx?$/.test(f) && !f.endsWith('.gen.ts'))
      .flatMap((f) => readFileSync(path.join(SRC, f), 'utf8').split('\n').flatMap((line, i) => (/eslint-disable(?!.* -- \S)/.test(line) ? [`${f}:${i + 1}`] : [])))
    expect(bare, `Say why after " -- ":\n${bare.join('\n')}`).toEqual([])
  })

  test('the rules catch what they are for', () => {
    const caught = (name: string, line: string) => broken(RULES[name]!, 'x.tsx', line).length === 1
    expect(caught('browser dropdown', '<select value={v}>')).toBe(true)
    expect(caught('own errorText', 'const errorText = (e: unknown) => String(e)')).toBe(true)
    expect(caught('browser box', "if (window.confirm('Sure?'))")).toBe(true)
    expect(caught('browser date or time picker', '<input type="date" />')).toBe(true)
    expect(caught('raw colour', 'className="text-red-600"')).toBe(true)
    expect(caught('hand-made text field', 'className="rounded-md border bg-background px-3"')).toBe(true)
    expect(caught('hand-made text field', 'className="field px-3"')).toBe(false)
  })
})
