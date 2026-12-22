// Which Nocha is running: the version bin/nocha update stamped (.output/version.json in the image), or, in
// dev (vite, or a bare .output), the checkout itself. Nocha is served from a copy, not from git, so
// the git HEAD says nothing about what's live: only the stamp does.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { hm, ymd } from '#/lib/dates'
import { CODE } from './paths.server'

export type NochaVersion = {
  /** The release's name, e.g. 20261216-224410-8c89774; 'dev' when not run from a release. */
  version: string
  commit: string
  subject: string
  /** The newest release (v1.2.3) this version has in it; null: none. */
  release?: string | null
  /** Times as YYYY-MM-DD HH:MM in Nocha computer's time (formatted here: the page's would differ per device). */
  committedAt: string
  builtAt: string | null
  startedAt: string
  /** Files in web/ that differed from the commit when it was built. */
  dirty: string[]
  fromRelease: boolean
  /** Commits to web/ since the live one: made but not deployed yet. null when git can't say. */
  notLive: number | null
}

const git = (...args: string[]) =>
  execFileSync('git', ['-C', CODE, ...args], { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] }).trim()

const startedAt = new Date().toISOString()

/** Read once: the release a process runs from never changes under it (deploys restart the service). */
const stamp: Omit<NochaVersion, 'startedAt' | 'notLive'> | null = (() => {
  // current/server/index.mjs → releases/<version>/version.json (realpath: current is a link that later deploys move).
  try {
    const entry = fs.realpathSync(process.argv[1] ?? '')
    const v = JSON.parse(fs.readFileSync(path.join(path.dirname(entry), '..', 'version.json'), 'utf8'))
    return { ...v, dirty: v.dirty ?? [], fromRelease: true }
  } catch {
    // Not a release: the checkout as it is.
  }
  try {
    const [commit, committedAt, subject] = git('log', '-1', '--format=%H%n%cI%n%s').split('\n')
    const dirty = git('status', '--porcelain', '--', 'web')
      .split('\n')
      .filter(Boolean)
      .map((l) => l.slice(3))
    return { version: 'dev', commit, subject, committedAt, builtAt: null, dirty, fromRelease: false }
  } catch {
    return null
  }
})()

/** What's live, to compare with a release (update.server.ts); deployed: not dev. */
export const liveVersion = () => ({ release: stamp?.release || null, commit: stamp?.commit ?? null, deployed: !!stamp?.fromRelease })

export function nochaVersion(): NochaVersion | null {
  if (!stamp) return null
  let notLive: number | null = null
  try {
    notLive = Number(git('rev-list', '--count', `${stamp.commit}..HEAD`, '--', 'web'))
  } catch {
    // A commit git doesn't know (history rewritten) or no git: say nothing.
  }
  const local = (iso: string | null) => {
    const d = iso ? new Date(iso) : null
    return d && !isNaN(+d) ? `${ymd(d)} ${hm(d)}` : null
  }
  return {
    ...stamp,
    committedAt: local(stamp.committedAt) ?? stamp.committedAt,
    builtAt: local(stamp.builtAt),
    startedAt: local(startedAt)!,
    notLive,
  }
}
