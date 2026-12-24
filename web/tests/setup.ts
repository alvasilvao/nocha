// Every test file gets its own empty notes folder and data folder (NOCHA_HOME, for state/nocha.db), set
// before the server modules load: they read NOTES_DIR and NOCHA_HOME once, at import.
// Never ~/notes or the real nocha.db.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll } from 'vitest'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nocha-test-'))
process.env.NOTES_DIR = path.join(tmp, 'notes')
process.env.NOCHA_HOME = path.join(tmp, 'ops')
// The tailnet name an install adds (nocha.toml's hosts, through docker/start).
process.env.NOCHA_HOSTS = 'nocha.tailnet-example.ts.net'
fs.mkdirSync(process.env.NOTES_DIR, { recursive: true })
// The daily notes in Daily/, as the tests write them (nocha.toml's [folders]; a test may write its own).
fs.mkdirSync(process.env.NOCHA_HOME, { recursive: true })
fs.writeFileSync(path.join(process.env.NOCHA_HOME, 'nocha.toml'), '[folders]\ndaily = "Daily"\n')
// The job reader (lib/jobs.py, through bin/job-config) of this checkout, on the test's jobs.
process.env.NOCHA_CODE = path.resolve(import.meta.dirname, '..', '..')
process.env.JOB_CONFIG = path.join(process.env.NOCHA_CODE, 'bin', 'job-config')
// Commits the tests make are by nobody in particular: a computer without a git name (GitHub's) runs them too.
for (const who of ['AUTHOR', 'COMMITTER']) {
  process.env[`GIT_${who}_NAME`] = 'Nocha test'
  process.env[`GIT_${who}_EMAIL`] = 'test@example.com'
}

afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }))
