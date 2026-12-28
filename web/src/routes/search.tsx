import { createFileRoute, useLoaderData, useNavigate } from '@tanstack/react-router'
import { Search } from 'lucide-react'
import { PaneHeader } from '#/components/PaneHeader'
import { RecentOnSearch } from '#/components/RecentNotes'
import { SearchBox, SearchResults } from '#/components/SidebarSearch'
import { SEARCH_TIPS } from '#/lib/search-query'

// Search, a place of its own (NavRail): messages in every channel, and notes. The words are in the
// address (?q=), so Back from a result comes back to the same results.
export const Route = createFileRoute('/search')({
  validateSearch: (s: Record<string, unknown>): { q?: string } => (typeof s.q === 'string' && s.q ? { q: s.q } : {}),
  head: () => ({ meta: [{ title: 'Search · Nocha' }] }),
  component: SearchPage,
})

function SearchPage() {
  const { q = '' } = Route.useSearch()
  const navigate = useNavigate({ from: '/search' })
  const { channels, recent, notesTree, runner } = useLoaderData({ from: '__root__' })
  // Each key replaces the entry, so history keeps one search, not a step per letter.
  const setQuery = (query: string) => navigate({ search: (s) => ({ side: s.side, q: query || undefined }), replace: true })
  return (
    <div>
      <PaneHeader title="Search" icon={<Search />} />
      <div className="page-column pt-3 pb-[30vh]">
        {/* Opened from the bar, ready to type; not when coming back to results (the keyboard would cover them). */}
        <SearchBox query={q} setQuery={setQuery} autoFocus={!q} />
        {q.trim() ? (
          <SearchResults query={q} channels={channels} tree={notesTree} canAsk={runner} />
        ) : (
          <>
            {/* Missing in a page's data kept from before there was one (offline). */}
            {recent && <RecentOnSearch recent={recent} tree={notesTree} />}
            <SearchTips onPick={(f) => setQuery(f)} />
          </>
        )}
      </div>
    </div>
  )
}

/** Search's filters (lib/search-query.ts), each a tap to start a search with it. */
function SearchTips({ onPick }: { onPick: (q: string) => void }) {
  return (
    <div className="px-4 py-6 text-sm text-muted-foreground">
      <p className="text-center">Messages in every channel, and notes. Narrow it down with:</p>
      <ul className="mx-auto mt-3 grid max-w-md gap-1.5">
        {SEARCH_TIPS.map(([f, what]) => (
          <li key={f}>
            <button onClick={() => onPick(f + ' ')} className="flex w-full items-baseline gap-2 rounded px-2 py-1 text-left hover:bg-accent">
              <code className="rounded bg-muted px-1.5 py-0.5 text-xs text-foreground">{f}</code>
              <span className="truncate text-xs">{what}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
