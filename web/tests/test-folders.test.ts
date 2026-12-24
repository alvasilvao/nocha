// Tests can't reach a real install's folders (server/paths.server.ts).
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkTestFolders } from '#/server/paths.server'

const tmp = path.join(os.tmpdir(), 'x')

describe('checkTestFolders', () => {
  it('refuses folders not given, or not temporary, under tests', () => {
    const real = path.join(os.homedir(), 'notes')
    expect(() => checkTestFolders({ VITEST: 'true' })).toThrow(/temporary/)
    expect(() => checkTestFolders({ VITEST: 'true', NOCHA_HOME: tmp })).toThrow(/NOTES_DIR/)
    expect(() => checkTestFolders({ VITEST: 'true', NOCHA_HOME: tmp, NOTES_DIR: real })).toThrow(/NOTES_DIR/)
    expect(() => checkTestFolders({ VITEST: 'true', NOCHA_HOME: tmp, NOTES_DIR: tmp })).not.toThrow()
    expect(() => checkTestFolders({})).not.toThrow()
  })
})
