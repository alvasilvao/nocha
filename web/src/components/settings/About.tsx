// Settings → About: which Nocha this is, and new versions of it.
import { Body, Group, Row, Section } from '#/components/settings/parts'
import { Link } from '@tanstack/react-router'
import type { NochaVersion } from '#/functions/version'
import { HowTo } from '#/components/HowTo'
import { Updates } from '#/components/Updates'
import { Button } from '#/components/ui/button'

/** Which Nocha is running: the version bin/nocha update built (server/version.server.ts), not the git checkout. */
export function About({ version: v, open, className }: { version: NochaVersion | null; open: boolean; className?: string }) {
  // Exactly a release (bin/nocha's exact_release): its number says which commit it is.
  const isRelease = !!v?.fromRelease && /^v\d+\.\d+\.\d+$/.test(v.version)
  return (
    <Section id="about" title="About" about="Which Nocha this is, and new versions of it." className={className}>
      {open && <Updates />}
      <Group
        title="This version"
        note={
          v?.fromRelease &&
          !!v.notLive &&
          `${v.notLive} ${v.notLive === 1 ? 'commit' : 'commits'} to Nocha here since this one, not live yet: bin/nocha deploy puts them in.`
        }
      >
        {!v ? (
          <Body className="text-muted-foreground">The version isn’t known: no stamp from bin/nocha update and no git.</Body>
        ) : (
          <>
            <Row label="Version" hint={isRelease ? v.version : !v.fromRelease ? 'dev (not deployed)' : v.release ? `${v.release} + unreleased changes` : 'unreleased'} />
            {!isRelease && (
              <Row
                label="Commit"
                hint={
                  <>
                    <code>{v.commit.slice(0, 7)}</code> {v.subject} · {v.committedAt}
                  </>
                }
              />
            )}
            {v.fromRelease && <Row label="Deployed" hint={v.builtAt ?? '—'} />}
            <Row label="Running since" hint={v.startedAt} />
            {v.dirty.length > 0 && (
              <HowTo title={`${v.fromRelease ? 'Built with' : 'With'} ${v.dirty.length} ${v.dirty.length === 1 ? 'change' : 'changes'} not committed`}>
                <ul className="space-y-0.5 font-mono text-xs text-muted-foreground">
                  {v.dirty.map((f) => (
                    <li key={f} className="break-all">
                      {f}
                    </li>
                  ))}
                </ul>
              </HowTo>
            )}
          </>
        )}
      </Group>
      <Group title="Help and website">
        <Row label="Every feature, explained" hint="⌘/Ctrl+/ shows the keyboard shortcuts">
          <Button asChild size="sm" variant="outline">
            <Link to="/help">Open Help</Link>
          </Button>
        </Row>
        <Row label="Website" hint="nochanotes.com">
          <Button asChild size="sm" variant="outline">
            <a href="https://nochanotes.com/" target="_blank" rel="noreferrer">
              Open website
            </a>
          </Button>
        </Row>
      </Group>
    </Section>
  )
}
