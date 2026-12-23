// The first runs of jobs made before the AI was signed in (Superpower your notes): kept in
// state/first-runs, and started once it is, wherever that's done. Server only.
import fs from 'node:fs'
import path from 'node:path'
import { ROOT } from '#/server/paths.server'
import { startJob } from '#/server/runs.server'

const FILE = () => path.join(ROOT, 'state', 'first-runs')

const waiting = () => {
  try {
    return fs.readFileSync(FILE(), 'utf8').split('\n').filter(Boolean)
  } catch {
    return []
  }
}

export function queueFirstRuns(names: string[]) {
  if (!names.length) return
  fs.mkdirSync(path.dirname(FILE()), { recursive: true })
  fs.writeFileSync(FILE(), [...new Set([...waiting(), ...names])].join('\n') + '\n')
}

/** Starts a job now. One that's going already is started. */
export async function startNow(name: string) {
  try {
    await startJob(name)
  } catch (e) {
    if (!(e instanceof Error && e.message.includes('running already'))) throw e
  }
}

/** Signed in: starts what waited for it, each once. One that's gone since, or won't start, is left to its time. */
export async function startQueued() {
  const names = waiting()
  if (!names.length) return
  fs.rmSync(FILE(), { force: true }) // before anything else looks
  for (const name of names)
    await startNow(name).catch((e: unknown) => console.error(`first run of ${name}:`, e))
}
