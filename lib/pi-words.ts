// What a pi run's rules allow (lib/pi-rules.ts). Only Node's own imports: tests/test_pi.py runs it on its own.
import { lstatSync, readdirSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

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

// A name as it's compared when there's none spelled as given: accents, spaces and apostrophes have more than one
// spelling (macOS's file names), and a model may type another.
const spelling = (name: string) =>
  name.normalize("NFC").replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, " ").replace(/\u2019/g, "'");

// Where a path given to a tool really is: the one place that is checked and then opened (pi-rules.ts hands it back
// to pi, which would otherwise look for other spellings, or read a file:// address, by itself). `making`: it may be
// a new file, named just as given. Throws when it's nowhere.
export function place(path: string, making = false): string {
  if (/^file:/i.test(path)) throw new Error("Give a plain path, not a file: address");
  const find = (full: string): string => {
    try {
      return realpathSync(full);
    } catch {
      if (lstatSync(full, { throwIfNoEntry: false })) throw new Error("That is a link to nowhere, or closed");
    }
    const up = find(dirname(full));
    const name = basename(full);
    if (making) return join(up, name);
    const other = readdirSync(up).find((n) => spelling(n) === spelling(name));
    if (other === undefined) throw new Error(`There is no ${full}`);
    return find(join(up, other));
  };
  return find(resolve(path.replace(/^~(?=$|\/)/, homedir())));
}

// What grep or find printed from `root`, without the lines about files `denied` covers: they only check where they start.
export function visible(text: string, root: string, denied: string[]): string {
  const hidden = (name: string) => denied.some((g) => matches(resolve(root, name), g));
  const about = (line: string) => [line, ...[...line.matchAll(/[:-]\d+[:-] /g)].map((m) => line.slice(0, m.index))];
  return text
    .split("\n")
    .filter((line) => !about(line).some(hidden))
    .join("\n");
}

/** A web page's text, its links' addresses after them. Read once from start to end: a page made to be slow isn't. */
export function pageText(html: string): string {
  const out: string[] = [];
  const closing = { script: /<\/script\b/gi, style: /<\/style\b/gi };
  let link = "";
  let at = 0;
  while (at < html.length) {
    const open = html.indexOf("<", at);
    const close = open < 0 ? -1 : html.indexOf(">", open + 1);
    if (close < 0) break;
    out.push(html.slice(at, open));
    if (!/[a-z/!?]/i.test(html[open + 1])) {
      out.push("<"); // not a tag: a < b
      at = open + 1;
      continue;
    }
    const tag = html.slice(open + 1, close);
    const name = /^\/?[a-z][a-z0-9]*/i.exec(tag)?.[0].toLowerCase();
    at = close + 1;
    if (name === "script" || name === "style") {
      const end = closing[name];
      end.lastIndex = at;
      const found = end.exec(html);
      if (!found) return tidy(out); // it never ends: nothing after it is text
      at = found.index;
    } else if (name === "a") link = /\bhref="(https?:[^"]+)"/i.exec(tag)?.[1] ?? "";
    else if (name === "/a" && link) {
      out.push(` (${link})`);
      link = "";
      continue;
    }
    out.push(" ");
  }
  out.push(html.slice(at));
  return tidy(out);
}

const tidy = (parts: string[]) =>
  parts
    .join("")
    .replace(/[ \t]+/g, " ")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n");
