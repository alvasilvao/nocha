// Running one of the code's bin/ tools (Python: they read and change jobs, agents and runs). Server only.
import { execFile } from 'node:child_process'
import path from 'node:path'
import { promisify } from 'node:util'
import { CODE } from '#/server/paths.server'

const run = promisify(execFile)

/** A tool's path in bin/. */
export const binPath = (name: string) => path.join(CODE, 'bin', name)

/**
 * A tool's output. When it fails, its own words are the error: what it said on stderr, without the mark
 * in front (✗, or bin/nocha-runs' name). `cmd`: its name in bin/, or a path (the tests' stand-ins).
 * `input`: for its stdin, such as a key, which a process's arguments would show.
 */
export async function runBin(cmd: string, args: string[], timeout: number, input?: string) {
  try {
    const going = run(path.isAbsolute(cmd) ? cmd : binPath(cmd), args, { timeout, maxBuffer: 8 << 20 })
    if (input !== undefined) {
      going.child.stdin?.on('error', () => {}) // it ended before reading it: its own words say why
      going.child.stdin?.end(input)
    }
    return (await going).stdout
  } catch (e) {
    const said = (e as { stderr?: string }).stderr?.trim().replace(/^(✗\s*|nocha-runs: )/, '')
    throw new Error(said || (e instanceof Error ? e.message : String(e)), { cause: e })
  }
}

/** A draft (lib/ask.py) stops itself: after 3 minutes, or 15 on a model of your own server. */
export const DRAFT_TIMEOUT = 920_000
