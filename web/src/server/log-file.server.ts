// The .jsonl logs Nocha keeps in the data folder's logs/ (note-conflicts, nocha-perf). Server only.
import fs from 'node:fs'
import path from 'node:path'

/** Adds lines to a log. Past `maxBytes` it moves to <name>.1.jsonl (replacing the one there) and starts again. */
export function appendLog(file: string, entries: unknown[], maxBytes: number) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  try {
    if (fs.statSync(file).size > maxBytes) fs.renameSync(file, file.replace(/\.jsonl$/, '.1.jsonl'))
  } catch {
    // No log yet.
  }
  fs.appendFileSync(file, entries.map((e) => JSON.stringify(e) + '\n').join(''))
}
