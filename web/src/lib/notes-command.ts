/** For a shell: in single quotes, whatever is in it. */
const quoted = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`

/**
 * The command that gives Nocha other notes (bin/nocha setup --notes), from a path as people paste one:
 * in quotes (Finder, Explorer), or with its spaces escaped (dragged into a terminal). `code`: the
 * folder Nocha was installed from. Null until it's a full path (bin/nocha reads ~ itself).
 */
export function notesCommand(path: string, code: string | null) {
  let p = path.trim()
  if (/^(['"]).*\1$/.test(p)) p = p.slice(1, -1)
  else p = p.replace(/\\(.)/g, '$1')
  if (!/^(~\/|\/)./.test(p) || /[\n\r]/.test(p)) return null
  return `${code ? `cd ${quoted(code)} && ` : ''}bin/nocha setup --notes ${quoted(p)}`
}
