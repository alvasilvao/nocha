// Settings → About: which Nocha this is.
import { Link } from '@tanstack/react-router'
import type { NochaVersion } from '#/functions/version'
import { cn } from '#/lib/utils'

/** Which Nocha is running: the version bin/nocha update built (server/version.server.ts), not the git checkout. */
export function About({ version: v, className }: { version: NochaVersion | null; className?: string }) {
  // Exactly a release (bin/nocha's exact_release): its number says which commit it is.
  const isRelease = !!v?.fromRelease && /^v\d+\.\d+\.\d+$/.test(v.version)
  return (
    <section id="about" className={cn('space-y-2', className)}>
      <h3 className="text-base font-semibold">About</h3>
      <p className="text-sm">
        <Link to="/help" className="text-primary underline">
          Help: every feature, explained
        </Link>
        <span className="text-muted-foreground"> · or ⌘/Ctrl+/ for the keyboard shortcuts</span>
      </p>
      {!v ? (
        <p className="text-sm text-muted-foreground">The version isn’t known: no stamp from bin/nocha update and no git.</p>
      ) : (
        <>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted-foreground">Version</dt>
            <dd className="font-mono text-xs leading-5 break-all">
              {isRelease ? v.version : !v.fromRelease ? 'dev (not deployed)' : v.release ? `${v.release} + unreleased changes` : 'unreleased'}{' '}
              <Link to="/settings/{-$section}" params={{ section: 'updates' }} className="font-sans text-primary underline">
                Check for updates
              </Link>
            </dd>
            {!isRelease && (
              <>
                <dt className="text-muted-foreground">Commit</dt>
                <dd className="min-w-0">
                  <span className="font-mono text-xs">{v.commit.slice(0, 7)}</span> {v.subject}
                  <div className="text-xs text-muted-foreground">{v.committedAt}</div>
                </dd>
              </>
            )}
            {v.fromRelease && (
              <>
                <dt className="text-muted-foreground">Deployed</dt>
                <dd>{v.builtAt ?? '—'}</dd>
              </>
            )}
            <dt className="text-muted-foreground">Running since</dt>
            <dd>{v.startedAt}</dd>
          </dl>
          {v.dirty.length > 0 && (
            <details className="text-xs text-muted-foreground">
              <summary className="cursor-pointer">
                {v.fromRelease ? 'Built with' : 'With'} {v.dirty.length} {v.dirty.length === 1 ? 'change' : 'changes'} not committed
              </summary>
              <ul className="mt-1 space-y-0.5 pl-4 font-mono">
                {v.dirty.map((f) => (
                  <li key={f} className="break-all">{f}</li>
                ))}
              </ul>
            </details>
          )}
          {v.fromRelease && !!v.notLive && (
            <p className="text-xs text-muted-foreground">
              {v.notLive} {v.notLive === 1 ? 'commit' : 'commits'} to Nocha here since this one, not live yet: bin/nocha deploy puts them in.
            </p>
          )}
        </>
      )}
    </section>
  )
}
