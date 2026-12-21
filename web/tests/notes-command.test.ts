// The command Welcome gives for other notes (lib/notes-command.ts), as a shell reads it.
import { execFileSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { notesCommand } from '#/lib/notes-command'

/** What bin/nocha would get as the folder. */
const folder = (typed: string) => {
  const c = notesCommand(typed, null)!
  return execFileSync('sh', ['-c', c.replace('bin/nocha setup --notes', "printf '%s'")], { encoding: 'utf8' })
}

describe('the command for other notes', () => {
  it('goes to the code first, when it knows where that is', () => {
    expect(notesCommand('~/Notes', '/Users/me/code/nocha')).toBe("cd '/Users/me/code/nocha' && bin/nocha setup --notes '~/Notes'")
    expect(notesCommand('~/Notes', null)).toBe("bin/nocha setup --notes '~/Notes'")
  })

  it('takes a path as it was pasted, and nothing in it runs', () => {
    expect(folder(' /Users/me/My Vault ')).toBe('/Users/me/My Vault')
    expect(folder("'/Users/me/My Vault'")).toBe('/Users/me/My Vault')
    expect(folder('/Users/me/My\\ Vault')).toBe('/Users/me/My Vault')
    expect(folder("/Users/me/Ana's $(date) `x`; ls")).toBe("/Users/me/Ana's $(date) `x`; ls")
  })

  it('waits for a full path', () => {
    for (const p of ['', '  ', 'Notes', '~', '/', '~/', '/a\nls']) expect(notesCommand(p, null)).toBeNull()
  })
})
