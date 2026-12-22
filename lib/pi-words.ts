// What a pi run's rules allow (lib/pi-rules.ts). No imports: tests/test_pi.py runs it on its own.

export type Command = { words: string[]; more: boolean };

// The words of one plain command, or null for anything a shell would do more with (a second command,
// a pipe, a redirect, a substitution, an expansion).
export function words(command: string): string[] | null {
  const out: string[] = [];
  let word: string | null = null;
  let quote = "";
  for (const c of command.trim()) {
    if (quote) {
      if (c === quote) quote = "";
      else if (quote === '"' && "$`\\".includes(c)) return null;
      else word += c;
    } else if (c === "'" || c === '"') {
      quote = c;
      word ??= "";
    } else if (c === " " || c === "\t") {
      if (word !== null) out.push(word);
      word = null;
    } else if (";&|<>()$`\\\n\r{}".includes(c)) return null;
    else word = (word ?? "") + c;
  }
  if (quote) return null;
  if (word !== null) out.push(word);
  return out;
}

export function allowed(command: string, rules: Command[]): boolean {
  const w = words(command);
  return w !== null && rules.some((r) => (r.more || w.length === r.words.length) && r.words.every((x, i) => w[i] === x));
}

// Whether a path is one a rule's glob covers: ** any folders, * anything within one name.
export function matches(path: string, glob: string): boolean {
  const re = glob
    .split(/(\*\*\/|\/\*\*$|\*\*|\*)/)
    .map((p) =>
      p === "**/" ? "(?:.*/)?" : p === "/**" ? "(?:/.*)?" : p === "**" ? ".*" : p === "*" ? "[^/]*" : p.replace(/[.+?^${}()|[\]\\]/g, "\\$&"),
    )
    .join("");
  return new RegExp(`^${re}$`).test(path);
}
