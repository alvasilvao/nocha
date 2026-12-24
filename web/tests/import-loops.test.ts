// The server's modules (src/server/) don't import each other in a circle: what one has at load may not be
// there yet for the other, and which one loads first changes with any import elsewhere. A type is fine.
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { expect, test } from 'vitest'

const SERVER = path.resolve(import.meta.dirname, '../src/server')

/** One from before this test; each uses the other only once everything's loaded. Don't add any: move what both need to a module of its own. */
const KNOWN = ['notes trash']

/** The server modules a module's text imports (or passes on), types aside. */
export function importsOf(text: string) {
  const found = text.matchAll(/^(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?['"](?:\.\/|#\/server\/)([\w-]+)\.server['"]/gm)
  return [...new Set([...found].map((m) => m[1]))]
}

/** Modules that reach each other, each group sorted, as one line. */
export function loops(graph: Map<string, string[]>) {
  const reach = new Map(
    [...graph.keys()].map((from) => {
      const seen = new Set<string>()
      const todo = [...(graph.get(from) ?? [])]
      for (let m = todo.pop(); m !== undefined; m = todo.pop()) if (!seen.has(m)) todo.push(...(seen.add(m), graph.get(m) ?? []))
      return [from, seen]
    }),
  )
  const groups = [...graph.keys()].filter((m) => reach.get(m)!.has(m)).map((m) => [...reach.get(m)!].filter((o) => reach.get(o)?.has(m)).sort().join(' '))
  return [...new Set(groups)].sort()
}

test('server modules don’t import each other in a circle', () => {
  const files = readdirSync(SERVER).filter((f) => f.endsWith('.server.ts'))
  const graph = new Map(files.map((f) => [f.replace('.server.ts', ''), importsOf(readFileSync(path.join(SERVER, f), 'utf8'))]))
  expect(graph.get('messages')).toContain('push') // it reads the imports at all
  // One that's gone: take it off KNOWN too.
  expect(loops(graph)).toEqual(KNOWN)
})

test('finds a loop, however it’s imported', () => {
  expect(importsOf(`import {\n  a,\n} from './b.server'\nimport type { C } from './c.server'\nexport { d } from '#/server/d.server'\nimport './e.server'`)).toEqual(['b', 'd', 'e'])
  expect(loops(new Map([['a', ['b']], ['b', ['c']], ['c', ['a']], ['d', ['a']]]))).toEqual(['a b c'])
})
