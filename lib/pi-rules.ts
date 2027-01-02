// A run's rules inside pi (lib/pi_run.py passes the run's allow and deny lists in NOCHA_PI_RULES): what
// may be written and not read, which commands bash may run, pi's own folder (its sign-in) closed to its
// file tools; and the web, since pi has no web tool: the provider's own search or web_search, and web_fetch.
// Where a run reads, writes and connects is also held by Landlock and the proxy (lib/runner.py).
import { execFile } from "node:child_process";
import { sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createBashTool, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { allowed, matches, pageText, place, visible, type Command } from "./pi-words.ts";

type Rules = {
  write: string[];
  noRead: string[];
  noWrite: string[];
  commands: "any" | Command[];
  web: boolean;
  search: boolean; // with the provider's own search (pi_run.py's NATIVE_SEARCH)
  closed: string;
  child: string[];
  connectors?: string[];
};

const PART = 50_000; // characters of a page at a time
const PARSE_MS = 10_000; // most pages take well under a second

export default async function (pi: ExtensionAPI) {
  const rules: Rules | null = JSON.parse(process.env.NOCHA_PI_RULES || "null");
  // Each command is confined more tightly than pi, away from its sign-in (lib/runner.py, command_box).
  const commands: { box: string[]; tmp: string } | null = JSON.parse(process.env.NOCHA_PI_COMMANDS || "null");
  if (commands) {
    const quoted = (word: string) => `'${word.replaceAll("'", "'\\''")}'`;
    const bash = createBashTool(process.cwd(), {
      exposeSessionEnvironment: false,
      spawnHook: ({ command, cwd, env }) => ({
        command: `exec ${[...commands.box, "bash", "-c", command].map(quoted).join(" ")}`,
        cwd,
        env: { ...env, TMPDIR: commands.tmp },
      }),
    });
    pi.registerTool({ ...bash, execute: (id, params, signal, onUpdate) => bash.execute(id, params, signal, onUpdate) });
  }

  pi.on("tool_call", async (event) => {
    if (!rules) return { block: true, reason: "no rules for this run" };
    const input = event.input as { command?: string; path?: string };
    if (event.toolName === "bash") {
      if (!commands) return { block: true, reason: "commands can't be confined in this run" };
      if (rules.commands !== "any" && !allowed(input.command ?? "", rules.commands))
        return {
          block: true,
          reason: `This run may only run one plain command at a time: ${rules.commands.map((c) => c.words.join(" ")).join("; ")}`,
        };
      return;
    }
    const writes = event.toolName === "edit" || event.toolName === "write";
    const searches = ["grep", "find", "ls"].includes(event.toolName);
    if (input.path === undefined && !writes && !searches) return;
    let path: string;
    try {
      path = place(input.path || ".", event.toolName === "write");
    } catch (e) {
      return { block: true, reason: (e as Error).message };
    }
    input.path = path; // what's opened is what was checked
    const closed = place(rules.closed);
    if (path === closed || path.startsWith(closed + sep) || closed.startsWith(path + sep))
      return { block: true, reason: "That folder is closed to runs" };
    const covered = (globs: string[]) => globs.some((g) => matches(path, g));
    if (covered(rules.noRead) || (writes && (covered(rules.noWrite) || !covered(rules.write))))
      return { block: true, reason: `The rules don't allow ${writes ? "changing" : "reading"} that` };
  });

  pi.on("tool_result", (event) => {
    if (!rules?.noRead.length || (event.toolName !== "grep" && event.toolName !== "find")) return;
    const root = (event.input as { path?: string }).path ?? process.cwd();
    const content = event.content.map((c) =>
      c.type === "text" ? { ...c, text: visible(c.text, root, rules.noRead).trim() || "No matches found" } : c,
    );
    return { content };
  });

  // The Responses API's own web search.
  pi.on("before_provider_request", (event) => {
    if (!rules?.search) return;
    const payload = event.payload as { tools?: unknown[] };
    return { ...payload, tools: [...(payload.tools ?? []), { type: "web_search" }] };
  });

  if (rules?.child.length) {
    pi.registerTool({
      name: "agent",
      label: "Helper agent",
      description: "Give a self-contained task to a helper with the same tools and rules; returns its answer",
      parameters: Type.Object({
        description: Type.String({ description: "A few words saying what it's for" }),
        prompt: Type.String({ description: "The task, with everything it needs to know" }),
      }),
      async execute(_id, params, signal, onUpdate) {
        const [program, ...args] = rules.child;
        const env = { ...process.env, NOCHA_PI_RULES: JSON.stringify({ ...rules, child: [] }) };
        const out = await new Promise<string>((done, fail) => {
          const run = execFile(program, args, { env, signal, maxBuffer: 50_000_000 }, (err, stdout, stderr) =>
            err ? fail(new Error(stderr || err.message)) : done(stdout),
          );
          // What each of its answers used, as it's said, so a helper that's stopped counts too (lib/usage.py).
          let rest = "";
          run.stdout?.on("data", (chunk) => {
            const lines = (rest + chunk).split("\n");
            rest = lines.pop() ?? "";
            for (const line of lines) {
              if (!line.startsWith('{"type":"message_end"')) continue;
              const { role, model, usage } = JSON.parse(line).message ?? {};
              if (role === "assistant") onUpdate?.({ content: [], details: { helper: { model, usage } } });
            }
          });
          run.stdin?.end(params.prompt);
        });
        const end = out
          .split("\n")
          .filter((l) => l.startsWith('{"type":"agent_end"'))
          .pop();
        const messages: { role: string; errorMessage?: string; content: { type: string; text?: string }[] }[] = end
          ? JSON.parse(end).messages
          : [];
        const last = messages.filter((m) => m.role === "assistant").pop();
        const text = last?.content.map((c) => (c.type === "text" ? c.text : "")).join("");
        if (!text) throw new Error(last?.errorMessage || "the helper gave no answer");
        return { content: [{ type: "text", text }], details: {} };
      },
    });
  }

  // The run's proxy answers this address and does the searching (lib/websearch.py): no key in here.
  pi.registerTool({
    name: "web_search",
    label: "Search the web",
    description: "Search the web: the title, address and best passages of each page found. Open one with web_fetch",
    parameters: Type.Object({ query: Type.String({ description: "What the page you want says, in plain words" }) }),
    async execute(_id, params, signal) {
      const body = await new Promise<string>((done, fail) => {
        const run = execFile(
          "curl",
          ["-sS", "--fail", "--max-time", "45", "--data-binary", "@-", "http://search.nocha.internal/"],
          { maxBuffer: 2_000_000, signal },
          (err, stdout, stderr) => (err ? fail(new Error(stderr || err.message)) : done(stdout)),
        );
        run.stdin?.end(JSON.stringify({ query: params.query }));
      });
      const found: { text?: string; error?: string } = JSON.parse(body);
      if (found.error) throw new Error(`The search didn't work: ${found.error}`);
      return { content: [{ type: "text", text: found.text ?? "" }], details: {} };
    },
  });

  // Connectors' tools, the same way: the proxy says which this run has, and calls them (lib/connectors.py).
  if (rules?.connectors?.length) {
    const { tools = [] } = await connectors({ list: true });
    for (const t of tools)
      pi.registerTool({
        name: t.name,
        label: t.name,
        description: t.description,
        parameters: Type.Unsafe<Record<string, unknown>>(t.schema),
        async execute(_id, params, signal) {
          const { text = "" } = await connectors({ tool: t.name, args: params }, signal);
          return { content: [{ type: "text", text }], details: {} };
        },
      });
  }

  pi.registerTool({
    name: "web_fetch",
    label: "Fetch a page",
    description: "Fetch a web page (http or https) and return its text as markdown, with its links. A long one comes in parts",
    parameters: Type.Object({
      url: Type.String({ description: "The page's address" }),
      from: Type.Optional(Type.Number({ description: "For the next part of a long page: the character to start at" })),
      whole: Type.Optional(Type.Boolean({ description: "Everything on the page, its menus too, not only its main text" })),
    }),
    async execute(_id, params, signal) {
      if (!/^https?:\/\//i.test(params.url)) throw new Error("only http and https addresses");
      const got = await new Promise<Buffer>((done, fail) =>
        execFile(
          "curl",
          // What it is and where it ended up, on two lines after the page.
          ["-sSL", "--fail", "--proto", "=http,https", "--max-time", "30", "--max-filesize", "5000000",
            "-w", "\n%{content_type}\n%{url_effective}", "--", params.url],
          { maxBuffer: 6_000_000, signal, encoding: "buffer" },
          (err, stdout, stderr) => (err ? fail(new Error(stderr.toString() || err.message)) : done(stdout)),
        ),
      );
      const text = await readable(got, params.whole === true, signal);
      const from = Math.min(Math.max(0, Math.floor(params.from ?? 0)), text.length);
      const end = Math.min(from + PART, text.length);
      const more = end < text.length ? `\n\n[Cut here: characters ${from} to ${end} of ${text.length}. Fetch it again with from: ${end} for more.]` : "";
      return { content: [{ type: "text", text: (text.slice(from, end) || "Nothing to read there.") + more }], details: {} };
    },
  });
}

type Tool = { name: string; description: string; schema: object };

/** Asks the run's proxy, which answers this address itself. */
async function connectors(ask: object, signal?: AbortSignal): Promise<{ tools?: Tool[]; text?: string }> {
  const body = await new Promise<string>((done, fail) => {
    const run = execFile(
      "curl",
      ["-sS", "--fail-with-body", "--max-time", "150", "--data-binary", "@-", "http://connectors.nocha.internal/"],
      { maxBuffer: 20_000_000, signal },
      (err, stdout, stderr) => (err ? fail(new Error(stdout || stderr || err.message)) : done(stdout)),
    );
    run.stdin?.on("error", () => {}); // refused before it was all sent
    run.stdin?.end(JSON.stringify(ask));
  });
  const got = JSON.parse(body) as { tools?: Tool[]; text?: string; error?: string };
  if (got.error) throw new Error(`The connector didn't do it: ${got.error}`);
  return got;
}

/** What curl gave, as text: a web page as markdown, any other text as it is. */
async function readable(got: Buffer, whole: boolean, signal?: AbortSignal): Promise<string> {
  const urlAt = got.lastIndexOf(10);
  const typeAt = got.lastIndexOf(10, urlAt - 1);
  const url = got.toString("utf8", urlAt + 1);
  const type = got.toString("utf8", typeAt + 1, urlAt).toLowerCase();
  const raw = got.subarray(0, typeAt);
  const kind = type.split(";")[0].trim();
  if ((kind && !/^text\/|json|xml|javascript|yaml|octet-stream/.test(kind)) || raw.subarray(0, 1000).includes(0))
    throw new Error(`It's ${kind || "not text"}: only web pages and text can be read`);
  const start = raw.toString("latin1", 0, 2000);
  const isPage = /html/.test(kind) || (!kind && /<(!doctype html|html|body)\b/i.test(start));
  const charset = /charset=["']?([\w-]+)/.exec(type)?.[1] ?? (isPage ? /<meta[^>]{0,200}charset=["']?([\w-]+)/i.exec(start)?.[1] : undefined);
  let body: string;
  try {
    body = new TextDecoder(charset ?? "utf-8").decode(raw);
  } catch {
    body = raw.toString(); // a charset nobody knows
  }
  if (!isPage) return body;
  const page = await new Promise<string>((done) => {
    const run = execFile(
      process.execPath,
      ["--max-old-space-size=512", fileURLToPath(new URL("page-text.mjs", import.meta.url)), url, whole ? "whole" : ""],
      { timeout: PARSE_MS, killSignal: "SIGKILL", maxBuffer: 20_000_000, signal, env: { PATH: process.env.PATH } },
      (err, stdout) => done(err ? "" : stdout),
    );
    run.stdin?.on("error", () => {}); // it ended before reading it all
    run.stdin?.end(body);
  });
  return page || pageText(body); // it couldn't be read, or not in time
}
