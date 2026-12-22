// Which commands a pi job's bash may run (lib/pi-rules.ts). No imports: tests/test_pi.py runs it on its own.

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

export function allowed(command: string, rules: string[][]): boolean {
  const w = words(command);
  return w !== null && rules.some((r) => r.every((x, i) => w[i] === x));
}
