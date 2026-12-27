// lib/help.md: the Help page as text, which agents read when asked how to do something in Nocha. After a change
// to the page (routes/help.tsx), `npm run help` writes it again.
import path from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { parseHTML } from 'linkedom'
import TurndownService from 'turndown'
import { expect, it, vi } from 'vitest'

vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<object>()),
  createFileRoute: () => (o: { component: () => React.ReactNode }) => o,
  useRouter: () => ({}),
  Link: ({ to, params, children }: { to: string; params?: { section?: string }; children: React.ReactNode }) => (
    <a href={to.replace('/{-$section}', params?.section ? `/${params.section}` : '')}>{children}</a>
  ),
}))
// Buttons that do something here: nothing to read.
vi.mock('#/components/GettingStarted', () => ({ OpenGettingStarted: () => null }))
vi.mock('#/components/LookAround', () => ({ LookAround: () => null }))
vi.mock('#/components/PaneHeader', () => ({ PaneHeader: () => null }))

it('lib/help.md says what the Help page says', async () => {
  const { Route } = await import('#/routes/help')
  const Page = (Route as unknown as { component: () => React.ReactNode }).component
  const { document } = parseHTML(`<!doctype html><html><body>${renderToStaticMarkup(<Page />)}</body></html>`)
  document.querySelectorAll('nav, h2 [aria-hidden]').forEach((x) => x.remove())
  const md = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-', codeBlockStyle: 'fenced' })
  md.addRule('key', { filter: 'kbd', replacement: (s) => s })
  // A list of terms (commands, filters, keys), a line each.
  md.addRule('term', { filter: 'dt', replacement: (s) => `\n- ${s.trim()}: ` })
  md.addRule('meaning', { filter: 'dd', replacement: (s) => s.trim() })
  // The page's own links in place (/settings/ai); no others work from an answer.
  md.addRule('link', { filter: 'a', replacement: (s, n) => (/^\/settings/.test((n as HTMLElement).getAttribute('href') ?? '') ? `[${s}](${(n as HTMLElement).getAttribute('href')})` : s) })
  const text = `# Help\n\n${md.turndown(document.body as unknown as HTMLElement).replace(/^- {3}/gm, '- ').replace(/\n{3,}/g, '\n\n')}\n`
  expect(text).toContain('Slash commands')
  expect(text.length).toBeGreaterThan(10_000)
  await expect(text).toMatchFileSnapshot(path.resolve(import.meta.dirname, '../../lib/help.md'))
})
